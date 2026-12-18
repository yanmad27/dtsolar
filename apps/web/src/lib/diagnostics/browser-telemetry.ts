import { getSessionId } from './ids';
import {
  BROWSER_TELEMETRY_LIMITS as L, BROWSER_TELEMETRY_PATH, redactString, sanitizeUrl,
  type BrowserTelemetryEvent,
} from '@dt/shared';

/** Browser telemetry collector (#403). Best-effort: never throws, never blocks, never retries. */
const QUEUE_MAX = 100;
const FLUSH_MS = 10_000;
const DEDUPE_MS = 5 * 60_000;
const MAX_BYTES = 24 * 1024; // well under the 32 KB server limit (keepalive bodies are also capped at 64 KB)
const API_PREFIX = '/api/v1';
export const TELEMETRY_URL = `${API_PREFIX}${BROWSER_TELEMETRY_PATH}`;

export const isTelemetryEnabled = (): boolean => {
  const v = process.env.NEXT_PUBLIC_BROWSER_TELEMETRY;
  return !(v === 'false' || v === '0');
};

const PRE = 10_000;
/** Redact first (bounded input), then truncate, so a secret is never cut in half and left unmasked. */
export const clip = (s: string, n: number): string => redactString(String(s).slice(0, PRE), { pii: true, maxLen: PRE }).slice(0, n);

const ID_SEG = /^(?:\d+|[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{12,}|[\w-]*\d[\w-]*\d[\w-]{6,})$/i;
/** `/api/v1/sites/12/x?q=1` → `/api/v1/sites/:id/x`. Never keeps ids or the query string. */
export function templatePath(url: string): string {
  const p = sanitizeUrl(url).split('?')[0];
  return p.split('/').map((s) => (ID_SEG.test(s) ? ':id' : s)).join('/');
}
const routeNow = (): string => clip(templatePath(window.location.pathname), L.route);

let getToken: () => string | null = () => null;
let queue: BrowserTelemetryEvent[] = [];
let started: (() => void) | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const seenErrors = new Map<string, { at: number; pending: number; event: BrowserTelemetryEvent | null }>();

const active = () => started !== null && getToken() !== null;

export function enqueue(e: BrowserTelemetryEvent): void {
  try {
    if (!active()) { queue = []; return; } // logged out: drop and forget what was captured before
    queue.push(e);
    if (queue.length > QUEUE_MAX) queue.splice(0, queue.length - QUEUE_MAX);
  } catch { /* never break the app */ }
}

export const queueLength = (): number => queue.length;

const encoder = new TextEncoder();
const byteLen = (s: string): number => encoder.encode(s).length;

/**
 * Send ONE keepalive batch (≤50 events, ≤24 KB of real UTF-8 bytes) per flush: parallel keepalive requests share the browser's
 * 64 KB in-flight budget and the excess is silently rejected. The rest stays queued for the next flush (bounded, oldest dropped).
 * Errors, 4xx and 5xx are swallowed; no retry.
 */
export function flush(): void {
  try {
    const token = getToken();
    if (!token || !started) { queue = []; return; }
    const batch: BrowserTelemetryEvent[] = [];
    let bytes = byteLen('{"events":[]}');
    let i = 0;
    for (; i < queue.length && batch.length < L.maxEvents; i++) {
      const n = byteLen(JSON.stringify(queue[i])) + 1;
      if (n + bytes > MAX_BYTES) {
        if (batch.length === 0) continue; // a single event that is still too large after clipping is dropped
        break;
      }
      batch.push(queue[i]);
      bytes += n;
    }
    queue = queue.slice(i);
    if (batch.length > 0) send(batch, token);
  } catch { /* swallow */ }
}

function send(events: BrowserTelemetryEvent[], token: string): void {
  try {
    const p = window.fetch(TELEMETRY_URL, {
      method: 'POST',
      keepalive: true,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, 'X-Session-Id': getSessionId() },
      body: JSON.stringify({ events }),
    });
    void Promise.resolve(p).catch(() => undefined);
  } catch { /* swallow */ }
}

export function recordFetchError(i: { method: string; url: URL; status?: number; errorClass?: string; durationMs: number; requestId: string; traceId: string; spanId: string }): void {
  try {
    if (i.url.pathname === TELEMETRY_URL) return;
    if (i.status !== undefined && i.status < 500) return; // 4xx are expected business outcomes
    enqueue({
      kind: 'fetch_error', ts: new Date().toISOString(), traceId: i.traceId, spanId: i.spanId,
      method: i.method.slice(0, L.method), path: clip(templatePath(i.url.pathname), L.path),
      ...(i.status !== undefined ? { status: i.status } : { errorClass: clip(i.errorClass ?? 'network', L.errorClass) }),
      durationMs: Math.min(Math.max(0, Math.round(i.durationMs)), L.maxDurationMs),
      requestId: i.requestId.slice(0, L.requestId), route: routeNow(),
    });
  } catch { /* swallow */ }
}

const urlRe = /https?:\/\/[^\s)'"]+/g;
const cleanFrame = (s: string) => clip(s.replace(urlRe, (u) => sanitizeUrl(u)), L.frame);

export function recordJsError(name: string, message: string, stack?: string): void {
  try {
    if (!active()) return;
    const msg = clip(message, L.message);
    const nm = clip(name || 'Error', L.name);
    const frames = (stack ?? '').split('\n').slice(1).map((f) => f.trim()).filter(Boolean).slice(0, L.frames).map(cleanFrame);
    const key = `${nm}|${msg}|${frames[0] ?? ''}`;
    const t = Date.now();
    const prev = seenErrors.get(key);
    if (prev && t - prev.at < DEDUPE_MS) { prev.pending++; return; }
    if (seenErrors.size > 200) seenErrors.clear();
    const ev: BrowserTelemetryEvent = { kind: 'js_error', ts: new Date().toISOString(), name: nm, message: msg, frames, route: routeNow(), count: 1 };
    seenErrors.set(key, { at: t, pending: 0, event: ev });
    enqueue(ev);
  } catch { /* swallow */ }
}

/** Fold suppressed repeats into the event that is about to be flushed (or still queued). */
function applyRepeats(): void {
  for (const v of seenErrors.values()) {
    if (v.pending > 0 && v.event && queue.includes(v.event)) { (v.event as { count: number }).count += v.pending; v.pending = 0; }
  }
}

/** The load event usually fires before the session restore finished: hold the page_load until a token exists (≤ 30 s). */
let pendingLoad: { ev: BrowserTelemetryEvent; at: number } | null = null;
function releasePageLoad(): void {
  if (!pendingLoad) return;
  if (active()) { enqueue(pendingLoad.ev); pendingLoad = null; } else if (Date.now() - pendingLoad.at > 30_000) pendingLoad = null;
}

function recordPageLoad(): void {
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (!nav) return;
    const r = (n: number) => (Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined);
    pendingLoad = { at: Date.now(), ev: { kind: 'page_load', ts: new Date().toISOString(), route: routeNow(), ttfbMs: r(nav.responseStart), domContentLoadedMs: r(nav.domContentLoadedEventEnd), loadMs: r(nav.loadEventEnd) } };
    releasePageLoad();
  } catch { /* swallow */ }
}

/** Starts the collector once; returns a stop function. `token` reads the in-memory access token (null = logged out). */
export function startBrowserTelemetry(token: () => string | null, onCleared?: (fn: () => void) => () => void): () => void {
  if (typeof window === 'undefined' || !isTelemetryEnabled()) return () => undefined;
  if (started) return started;
  getToken = token;
  const onError = (ev: ErrorEvent) => {
    const err = ev.error as unknown;
    if (err instanceof Error) recordJsError(err.name, err.message, err.stack);
    else recordJsError('Error', ev.message || 'Script error');
  };
  const onRej = (ev: PromiseRejectionEvent) => {
    const r = ev.reason as unknown;
    if (r instanceof Error) recordJsError(r.name, r.message, r.stack);
    else recordJsError('UnhandledRejection', typeof r === 'string' ? r : 'Unhandled promise rejection');
  };
  const doFlush = () => { releasePageLoad(); applyRepeats(); flush(); };
  const onVis = () => { if (document.visibilityState === 'hidden') doFlush(); };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRej);
  document.addEventListener('visibilitychange', onVis);
  window.addEventListener('pagehide', doFlush);
  timer = setInterval(doFlush, FLUSH_MS);
  const stop = () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRej);
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('pagehide', doFlush);
    if (timer) clearInterval(timer);
    timer = null; started = null; queue = []; pendingLoad = null; seenErrors.clear(); getToken = () => null;
  };
  const unsub = onCleared?.(() => { queue = []; pendingLoad = null; });
  started = () => { unsub?.(); stop(); };
  if (document.readyState === 'complete') setTimeout(recordPageLoad, 0);
  else window.addEventListener('load', () => setTimeout(recordPageLoad, 0), { once: true });
  return started;
}
