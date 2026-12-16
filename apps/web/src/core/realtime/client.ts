import { io, type Socket } from 'socket.io-client';

export const REALTIME_NAMESPACE = '/realtime';
export const MAX_RECOVERY_ATTEMPTS = 4;
const BACKOFF_BASE_MS = 1000;
const BACKOFF_MAX_MS = 30_000;
/** After give-up, one probe (refresh + reconnect) this often until a connect succeeds. */
export const GIVE_UP_RETRY_MS = 60_000;
/** Exponential backoff with jitter: ~1s, 2s, 4s … capped at 30s (attempt starts at 1). */
export const recoveryDelay = (attempt: number, rnd: () => number = Math.random): number =>
  Math.round(Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (attempt - 1)) * (0.5 + rnd() * 0.5));

export type EventHandler = (payload: unknown, event: string) => void;
export type SocketFactory = (url: string, opts: Record<string, unknown>) => Socket;

export interface RealtimeClientOptions {
  /** Current in-memory access token (read on every connection attempt). */
  getToken: () => string | null;
  /** Called (single in-flight, with backoff) when the server rejects the token; should refresh the session. Throw or resolve `null` = no new token (transient): back off. */
  onUnauthorized?: () => void | Promise<unknown>;
  /** Called once when recovery gave up (token still rejected / refresh failing after MAX_RECOVERY_ATTEMPTS). Realtime is down; never log the user out from here (REST 401 handling owns the session). */
  onGiveUp?: () => void;
  /** Server origin. Default: same origin (Next proxies /socket.io to the API in dev; nginx in production). */
  url?: string;
  factory?: SocketFactory;
}

/**
 * One socket per client. Handlers are kept in a registry and fed from `onAny`, so they survive reconnects and a
 * handler is never attached to the socket twice. The client never sends an org id: the server joins `org:<id>` from the JWT.
 */
export class RealtimeClient {
  private socket: Socket | null = null;
  private readonly handlers = new Map<string, Set<EventHandler>>();
  private readonly anyHandlers = new Set<EventHandler>();
  private readonly downListeners = new Set<(down: boolean) => void>();
  private readonly statusListeners = new Set<(connected: boolean) => void>();
  private readonly factory: SocketFactory;
  connected = false;
  private failures = 0;
  private gaveUp = false;
  private recovering = false;
  /** Token the socket last authenticated with; a different current token means a refresh already happened elsewhere. */
  private authedToken: string | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly opts: RealtimeClientOptions) {
    this.factory = opts.factory ?? ((url, o) => io(url, o));
  }

  /** Opens the connection (no-op if already open or without a token) — exactly one socket per client. */
  connect(): void {
    if (this.socket || !this.opts.getToken()) return;
    this.authedToken = this.opts.getToken();
    const base = this.opts.url ?? (typeof window !== 'undefined' ? window.location.origin : '');
    const s = this.factory(`${base}${REALTIME_NAMESPACE}`, {
      // Function form: evaluated on every (re)connection attempt, so a refreshed token is always used.
      auth: (cb: (d: { token: string | null }) => void) => { this.authedToken = this.opts.getToken(); cb({ token: this.authedToken }); },
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 30_000,
      randomizationFactor: 0.5,
    });
    this.socket = s;
    s.on('connect', () => { this.failures = 0; if (this.gaveUp) { this.gaveUp = false; this.setDown(false); } this.setConnected(true); });
    s.on('disconnect', (reason: string) => {
      this.setConnected(false);
      // The server disconnects at token expiry and socket.io does not auto-reconnect after a server-initiated disconnect.
      if (reason === 'io server disconnect' && this.socket === s) this.scheduleRecovery(s);
    });
    s.on('connect_error', (err: Error) => {
      this.setConnected(false);
      if (err.message === 'unauthorized' && this.socket === s) this.scheduleRecovery(s);
      else if (this.gaveUp && this.socket === s) this.armSlowRetry(s); // a probe failed for a non-auth reason: keep probing
    });
    s.onAny((event: string, payload: unknown) => this.dispatch(event, payload));
  }

  /** Closes the socket and reopens it. Does NOT reset the recovery budget (a refresh-driven reconnect must not make recovery unbounded). */
  reconnect(): void {
    this.disconnect();
    this.connect();
  }

  /** Clears the recovery budget and the `down` flag. Call on login/logout (enabled flips) and when the session identity changes, never from recovery. */
  reset(): void {
    this.failures = 0;
    this.gaveUp = false;
    if (!this.recovering && this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.setDown(false);
  }

  /** True once recovery gave up; cleared by a successful `connect` or `reset()`. */
  get down(): boolean { return this.gaveUp; }

  onDown(fn: (down: boolean) => void): () => void {
    this.downListeners.add(fn);
    return () => { this.downListeners.delete(fn); };
  }

  private setDown(v: boolean) {
    for (const fn of [...this.downListeners]) fn(v);
  }

  disconnect(): void {
    const s = this.socket;
    this.socket = null;
    this.recovering = false;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!s) return;
    s.removeAllListeners();
    s.offAny();
    s.disconnect();
    this.setConnected(false);
  }

  /** Subscribes to one event name; returns the unsubscribe function. */
  on(event: string, handler: EventHandler): () => void {
    let set = this.handlers.get(event);
    if (!set) this.handlers.set(event, (set = new Set()));
    set.add(handler);
    return () => { set.delete(handler); };
  }

  /** Subscribes to every event (used by query invalidation). */
  onAnyEvent(handler: EventHandler): () => void {
    this.anyHandlers.add(handler);
    return () => { this.anyHandlers.delete(handler); };
  }

  onStatus(fn: (connected: boolean) => void): () => void {
    this.statusListeners.add(fn);
    return () => { this.statusListeners.delete(fn); };
  }

  /** Serialized (one in-flight) authorization recovery: backoff → refresh → reconnect; gives up after MAX_RECOVERY_ATTEMPTS. */
  private scheduleRecovery(s: Socket) {
    if (this.recovering) return;
    if (!this.opts.getToken()) return; // logged out: nothing to refresh, never reconnect without a token
    if (this.gaveUp) { this.armSlowRetry(s); return; } // a failed probe lands here: keep probing
    if (this.failures >= MAX_RECOVERY_ATTEMPTS) {
      this.gaveUp = true;
      this.setDown(true);
      this.opts.onGiveUp?.();
      this.armSlowRetry(s);
      return;
    }
    this.recovering = true;
    this.failures++;
    this.timer = setTimeout(() => { this.timer = null; void this.recover(s); }, recoveryDelay(this.failures));
  }

  /** After give-up: one probe per GIVE_UP_RETRY_MS (refresh + reconnect) until a connect succeeds; a successful connect clears `down`. */
  private armSlowRetry(s: Socket) {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.socket !== s || this.recovering || !this.opts.getToken()) return;
      this.recovering = true;
      void this.recover(s);
    }, GIVE_UP_RETRY_MS);
  }

  private async recover(s: Socket) {
    let transient = false;
    // The token changed since this socket authenticated (e.g. a REST 401 already refreshed it): reconnect with it, do not rotate the refresh token again.
    const alreadyRefreshed = this.opts.getToken() !== this.authedToken;
    if (!alreadyRefreshed) try { transient = (await this.opts.onUnauthorized?.()) === null; } catch { transient = true; } // null / throw: no new token
    if (this.socket !== s) return; // disconnected / replaced meanwhile (disconnect() already reset state)
    this.recovering = false;
    if (transient) { this.scheduleRecovery(s); return; } // refresh could not complete: back off again
    if (!this.opts.getToken()) return; // refresh ended the session: do not connect
    if (!s.active) s.connect(); // re-runs the auth function with the fresh token; a rejection loops back through the counter
  }

  private dispatch(event: string, payload: unknown) {
    for (const h of [...(this.handlers.get(event) ?? [])]) { try { h(payload, event); } catch { /* one bad handler must not break others */ } }
    for (const h of [...this.anyHandlers]) { try { h(payload, event); } catch { /* idem */ } }
  }

  private setConnected(v: boolean) {
    if (this.connected === v) return;
    this.connected = v;
    for (const fn of [...this.statusListeners]) fn(v);
  }
}
