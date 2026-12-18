import type { ErrorBody, AuthResponse } from '@dt/shared';
import '@/lib/diagnostics'; // installs the fetch wrapper (X-Request-Id / X-Session-Id) at import

const BASE = '/api/v1';

// Access token lives in module memory only (never localStorage / cookies readable by JS).
let accessToken: string | null = null;
/** `transient` = refresh could not be completed (429/5xx/network) but the session was NOT proven dead. */
let onSession: ((r: AuthResponse | null, transient?: boolean) => void) | null = null;
let refreshing: Promise<AuthResponse | null> | null = null;

export const getAccessToken = () => accessToken;
/**
 * Non-secret "a session exists" flag. The refresh cookie is httpOnly (invisible to JS), so without this flag an anonymous
 * visitor's /login would probe POST /auth/refresh and log a console 401. The flag is a plain '1' (never a token): set with
 * every access token, cleared when the session is lost or the user logs out. Storage failures count as "maybe logged in".
 */
const HINT_KEY = 'dt.session';
export function hasSessionHint(): boolean {
  try { return localStorage.getItem(HINT_KEY) === '1'; } catch { return true; }
}
function setHint(on: boolean) {
  try { if (on) localStorage.setItem(HINT_KEY, '1'); else localStorage.removeItem(HINT_KEY); } catch { /* storage unavailable */ }
}
const clearListeners = new Set<() => void>();
/** Called whenever the access token is cleared (logout, lost session). Returns an unsubscribe. */
export const onTokenCleared = (fn: () => void) => { clearListeners.add(fn); return () => { clearListeners.delete(fn); }; };
export const setAccessToken = (t: string | null) => {
  accessToken = t; setHint(t !== null);
  if (t === null) clearListeners.forEach((fn) => { try { fn(); } catch { /* listeners must not break auth */ } });
};
/** AuthProvider registers here to learn about refreshed / lost sessions. */
export const subscribeSession = (fn: typeof onSession) => { onSession = fn; };

export class HttpError extends Error {
  constructor(public status: number, message: string, public details?: string[], public traceId?: string) { super(message); }
}

async function toError(res: Response): Promise<HttpError> {
  const body = (await res.json().catch(() => ({}))) as Partial<ErrorBody>;
  const msg = Array.isArray(body.message) ? body.message.join(', ') : body.message;
  const details = Array.isArray(body.details) ? (body.details as unknown[]).map(String) : undefined;
  const traceId = (typeof body.traceId === 'string' && body.traceId) || res.headers.get('X-Request-Id') || undefined;
  return new HttpError(res.status, msg ?? res.statusText, details, traceId);
}

/** Bump on login/logout: refresh results from an older generation are discarded. */
let generation = 0;
export function bumpGeneration() {
  generation++;
  refreshing = null; // never join a refresh started under an older session
}

/**
 * Serialize the refresh request across tabs of the same origin (Web Locks). The refresh cookie rotates and is shared
 * by all tabs: two tabs refreshing at once would present the same token, and the server treats the second as a replay
 * and revokes the family. Under the lock the later tab reads the cookie the earlier tab just received.
 */
const REFRESH_TIMEOUT_MS = 10_000;

/** Outcome of one refresh request; `status` 0 = no usable response (network error, timeout, unreadable/invalid body). */
interface RefreshResult { status: number; retryAfter: string | null; data?: AuthResponse }

/** The request AND its body read are bounded by one abort timer so a stalled server can never hold the cross-tab lock. */
async function refreshRequest(): Promise<RefreshResult> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), REFRESH_TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include', signal: ctl.signal });
    const retryAfter = res.headers.get('Retry-After');
    if (!res.ok) return { status: res.status, retryAfter };
    const data = (await res.json()) as Partial<AuthResponse> | null;
    if (!data || typeof data.accessToken !== 'string' || !data.accessToken) return { status: 0, retryAfter }; // malformed 200 → transient
    return { status: res.status, retryAfter, data: data as AuthResponse };
  } catch {
    return { status: 0, retryAfter: null }; // network error, timeout (abort) or unreadable body → transient
  } finally {
    clearTimeout(timer);
  }
}

function postRefresh(): Promise<RefreshResult> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  return locks ? (locks.request('dt-auth-refresh', refreshRequest) as unknown as Promise<RefreshResult>) : refreshRequest();
}

const RETRY_DEFAULT_MS = 1000;
const RETRY_MAX_MS = 5000;
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Delay before the single retry of a transient failure; null = do not retry (Retry-After too long). */
function retryDelay(res: RefreshResult): number | null {
  const ra = res.retryAfter;
  if (ra == null) return RETRY_DEFAULT_MS;
  const secs = Number(ra);
  if (!Number.isFinite(secs) || secs < 0) return RETRY_DEFAULT_MS;
  return secs * 1000 > RETRY_MAX_MS ? null : Math.max(secs * 1000, 0);
}

class TransientRefreshError extends Error {}

/** One refresh attempt (+ at most one retry): 200 → data, 401/403 → throws HttpError (logged out), else TransientRefreshError. */
async function refreshOnce(): Promise<AuthResponse> {
  for (let attempt = 0; ; attempt++) {
    const res = await postRefresh();
    if (res.data) return res.data;
    if (res.status === 401 || res.status === 403) throw new HttpError(res.status, 'Unauthorized');
    const delay = retryDelay(res);
    if (attempt >= 1 || delay === null) throw new TransientRefreshError();
    await sleep(delay);
  }
}

/** Single-flight refresh: concurrent callers share one request (refresh token rotates). */
export function refreshSession(): Promise<AuthResponse | null> {
  if (refreshing) return refreshing;
  const gen = generation;
  const self: { p?: Promise<AuthResponse | null> } = {};
  const p = (async () => {
    try {
      const data = await refreshOnce();
      if (gen !== generation) return null; // stale: a login/logout happened meanwhile
      setAccessToken(data.accessToken);
      onSession?.(data);
      return data;
    } catch (e) {
      if (gen !== generation) return null;
      if (e instanceof TransientRefreshError) { onSession?.(null, true); return null; } // keep the session; only 401 logs out
      setAccessToken(null);
      onSession?.(null);
      return null;
    } finally {
      if (refreshing === self.p) refreshing = null;
    }
  })();
  self.p = p;
  refreshing = p;
  return p;
}

function send(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body) headers.set('Content-Type', 'application/json');
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  return fetch(`${BASE}${path}`, { ...init, headers, credentials: 'include' });
}

/**
 * Shared 401 handling for `api()` and transports that bypass it (file upload/download): on a 401 refresh once and replay;
 * a 401 on the replay is terminal (session cleared). Guards: nothing is refreshed or replayed (and the session is never
 * cleared) once the session generation changed (login/logout meanwhile), and when the token already changed since the
 * failed attempt (another request refreshed) the replay just uses the current token, without a redundant refresh.
 * `run` must read the token at call time.
 */
export async function withSession<R>(run: () => Promise<R>, statusOf: (r: R) => number): Promise<R> {
  const gen = generation;
  const usedToken = accessToken;
  let r = await run();
  if (statusOf(r) !== 401 || gen !== generation) return r;
  if (!(accessToken && accessToken !== usedToken)) {
    if (!(await refreshSession()) || gen !== generation) return r;
  }
  r = await run(); // replay exactly once
  if (statusOf(r) === 401 && gen === generation) { // terminal: session is unusable, no further refresh
    setAccessToken(null);
    onSession?.(null);
  }
  return r;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = path.startsWith('/auth/') ? await send(path, init) : await withSession(() => send(path, init), (r) => r.status);
  if (!res.ok) throw await toError(res);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}
