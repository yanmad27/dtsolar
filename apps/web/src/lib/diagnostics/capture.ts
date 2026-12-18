import { redactString, sanitizeUrl, type ClientEvent } from '@dt/shared';
import { pushEvent, setPendingFlush } from './buffer';
import { recordFetchError, TELEMETRY_URL } from './browser-telemetry';
import { getSessionId, newRequestId, newTraceparent } from './ids';

/** Local until #394 adds `otelTraceId` to the shared net event DTO. */
type NetEvent = Extract<ClientEvent, { type: 'net' }> & { otelTraceId?: string };

const KEY = Symbol.for('dt.diagnostics.installed');
type Uninstall = () => void;
type Holder = { [KEY]?: Uninstall };

const MSG_MAX = 500;
const STACK_MAX = 1500;
const now = () => Date.now();
const PRE = 10_000;
/** Redact first (bounded input), then truncate to n, so a secret is never cut in half and left unmasked. */
const clip = (s: string, n: number) => redactString(s.slice(0, PRE), { pii: true, maxLen: PRE }).slice(0, n);

const ARG_MAX = 500;
const MAX_NODES = 500;
/** Per-arg bounded stringify: never serializes a huge object in full. */
function fmt(a: unknown): string {
  if (typeof a === 'string') return a.slice(0, ARG_MAX);
  if (a instanceof Error) return `${a.name}: ${a.message}`.slice(0, ARG_MAX);
  try {
    let nodes = 0;
    const out = JSON.stringify(a, (_k, v: unknown) => {
      if (++nodes > MAX_NODES) throw new RangeError('too large');
      return typeof v === 'string' && v.length > ARG_MAX ? v.slice(0, ARG_MAX) : v;
    });
    return (out ?? String(a)).slice(0, ARG_MAX);
  } catch { return '[unserializable]'; }
}

function isApiUrl(u: URL): boolean {
  return u.origin === window.location.origin && u.pathname.startsWith('/api/') && u.pathname !== TELEMETRY_URL;
}

function installFetch(): Uninstall {
  const orig = window.fetch;
  const wrapped: typeof fetch = async (input, init) => {
    let url: URL;
    try {
      url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    } catch { return orig.call(window, input, init); }
    if (!isApiUrl(url)) return orig.call(window, input, init);

    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const rid = newRequestId();
    headers.set('X-Request-Id', rid);
    headers.set('X-Session-Id', getSessionId());
    const tp = newTraceparent();
    headers.set('traceparent', tp.header);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const path = sanitizeUrl(url.pathname + url.search);
    const t0 = performance.now();
    try {
      const res = await orig.call(window, input, { ...init, headers });
      const traceId = res.headers.get('X-Request-Id') ?? rid;
      pushEvent({ t: now(), type: 'net', method, path, status: res.status, ms: Math.round(performance.now() - t0), traceId, otelTraceId: tp.traceId } as NetEvent);
      recordFetchError({ method, url, status: res.status, durationMs: performance.now() - t0, requestId: rid, traceId: tp.traceId, spanId: tp.spanId });
      return res;
    } catch (e) {
      pushEvent({ t: now(), type: 'net', method, path, status: 0, ms: Math.round(performance.now() - t0), traceId: rid, otelTraceId: tp.traceId, error: e instanceof Error ? e.name : 'error' } as NetEvent);
      recordFetchError({ method, url, errorClass: e instanceof DOMException && e.name === 'AbortError' ? 'abort' : 'network', durationMs: performance.now() - t0, requestId: rid, traceId: tp.traceId, spanId: tp.spanId });
      throw e;
    }
  };
  window.fetch = wrapped;
  return () => { if (window.fetch === wrapped) window.fetch = orig; };
}

function installConsole(): Uninstall {
  const origErr = console.error;
  const origWarn = console.warn;
  const make = (level: 'error' | 'warn', orig: (...a: unknown[]) => void) => (...args: unknown[]) => {
    try { pushEvent({ t: now(), type: 'console', level, msg: clip(args.map(fmt).join(' '), MSG_MAX) }); } catch { /* never break logging */ }
    orig.apply(console, args);
  };
  const e = make('error', origErr);
  const w = make('warn', origWarn);
  console.error = e;
  console.warn = w;
  return () => { if (console.error === e) console.error = origErr; if (console.warn === w) console.warn = origWarn; };
}

function installErrors(): Uninstall {
  const onError = (ev: ErrorEvent) => {
    const err = ev.error as unknown;
    pushEvent({ t: now(), type: 'error', msg: clip(ev.message || fmt(err), MSG_MAX), stack: err instanceof Error && err.stack ? clip(err.stack, STACK_MAX) : undefined });
  };
  const onRej = (ev: PromiseRejectionEvent) => {
    const r = ev.reason as unknown;
    pushEvent({ t: now(), type: 'rejection', msg: clip(fmt(r), MSG_MAX), stack: r instanceof Error && r.stack ? clip(r.stack, STACK_MAX) : undefined });
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRej);
  return () => { window.removeEventListener('error', onError); window.removeEventListener('unhandledrejection', onRej); };
}

const FIELD_SELECTOR = 'input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=combobox],[role=searchbox],[role=spinbutton],[role=slider]';
const SENSITIVE_AC = /cc-|one-time-code|password/i;

/** Short descriptor of a click target; null = record nothing. Never reads values. */
export function describeTarget(el: Element | null): string | null {
  if (!el) return null;
  const field = el.closest(FIELD_SELECTOR);
  if (field) {
    const type = (field.getAttribute('type') ?? '').toLowerCase();
    const ac = field.getAttribute('autocomplete') ?? '';
    if (type === 'password' || SENSITIVE_AC.test(ac)) return null;
    return '[input]';
  }
  const t = el.closest('button,a,[role=button],[role=menuitem],[role=tab],[role=link]') ?? el;
  const parts = [t.tagName.toLowerCase()];
  const role = t.getAttribute('role');
  if (role) parts.push(`role=${role}`);
  const tid = t.getAttribute('data-testid');
  if (tid) parts.push(`testid=${tid}`);
  const label = t.getAttribute('aria-label') ?? (t.matches('button,a,[role]') ? t.textContent?.trim().replace(/\s+/g, ' ') : '');
  if (label) parts.push(`"${label.slice(0, 40)}"`);
  return clip(parts.join(' '), 120);
}

function installClicks(): Uninstall {
  const onClick = (ev: MouseEvent) => {
    const target = describeTarget(ev.target instanceof Element ? ev.target : null);
    if (target) pushEvent({ t: now(), type: 'click', target });
  };
  document.addEventListener('click', onClick, true);
  return () => document.removeEventListener('click', onClick, true);
}

const MOUSE_WINDOW_MS = 1000;
const QUANT = 20;
function installMouse(): Uninstall {
  let start = 0;
  let moves = 0;
  let x = 0;
  let y = 0;
  const flush = () => {
    if (moves > 0) pushEvent({ t: start, type: 'mouse', x: Math.round(x / QUANT) * QUANT, y: Math.round(y / QUANT) * QUANT, moves });
    moves = 0;
  };
  const onMove = (ev: MouseEvent) => {
    const t = now();
    if (moves > 0 && t - start >= MOUSE_WINDOW_MS) flush();
    if (moves === 0) start = t;
    moves++;
    x = ev.clientX;
    y = ev.clientY;
  };
  document.addEventListener('mousemove', onMove, { capture: true, passive: true });
  setPendingFlush(flush);
  return () => { document.removeEventListener('mousemove', onMove, true); setPendingFlush(null); moves = 0; };
}

export function recordRoute(path: string): void {
  pushEvent({ t: now(), type: 'route', path: sanitizeUrl(path) });
}

/** Idempotent: a second call while installed is a no-op. Browser only. */
export function installDiagnostics(): void {
  if (typeof window === 'undefined') return;
  const h = window as unknown as Holder;
  if (h[KEY]) return;
  const undo = [installFetch(), installConsole(), installErrors(), installClicks(), installMouse()];
  h[KEY] = () => { undo.reverse().forEach((u) => u()); delete h[KEY]; };
}

export function uninstallDiagnostics(): void {
  if (typeof window === 'undefined') return;
  (window as unknown as Holder)[KEY]?.();
}

export const isInstalled = () => typeof window !== 'undefined' && !!(window as unknown as Holder)[KEY];
