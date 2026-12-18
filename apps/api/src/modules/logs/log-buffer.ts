import { APP_LOG_LIMITS, BROWSER_TELEMETRY_LOG_CONTEXT, BROWSER_TELEMETRY_PATH, isOtelTraceId, type LogSource } from '@dt/shared';
import { isDecimalId } from '../../core/validators';
import type { LogRecord } from '../../core/logging';

/** Row shape written to `app_logs` (camelCase props of the AppLog entity, minus id). */
export interface LogRow {
  ts: Date; level: string; source: string; context: string | null; message: string;
  traceId: string | null; otelTraceId: string | null; sessionId: string | null; organizationId: string | null; userId: string | null;
  method: string | null; path: string | null; status: number | null; durationMs: number | null; jobName: string | null;
  stack: string | null; fields: Record<string, unknown> | null;
}
export type FlushFn = (rows: LogRow[]) => Promise<void>;

export const LOG_BUFFER_MAX = 5000;
export const LOG_FLUSH_SIZE = 200;
export const LOG_FLUSH_MS = 2000;
/** Max pre-auth (no organization) rows kept per minute: 4xx/5xx and warn/error only, so a scanner cannot fill the table. */
export const ANON_ROWS_PER_MINUTE = 120;
export const ANON_LIMITS = { job: 200, access: 60, other: 60 } as const;

const cut = (s: string | undefined | null, n: number): string | null => (s == null ? null : s.length > n ? s.slice(0, n) : s);
/** #403: access lines of the telemetry POST (any status) are not persisted: a flood of rejected posts must not fill `app_logs`. VictoriaLogs keeps them. */
const isBrowserTelemetryPath = (p: string | null): boolean => !!p && p.toLowerCase().replace(/\/+$/, '') === `/api/v1${BROWSER_TELEMETRY_PATH}`;
const isHealthOrSocket = (p: string | null): boolean => !!p && /^\/(api\/v1\/health|socket\.io)(\/|$)/.test(p);

/** Pure mapping + persistence rules; null = do not persist. Every field is truncated to APP_LOG_LIMITS. */
export function toRow(rec: LogRecord, source: LogSource): LogRow | null {
  if (rec.level !== 'error' && rec.level !== 'warn' && rec.level !== 'log') return null;
  if (rec.context === BROWSER_TELEMETRY_LOG_CONTEXT) return null; // #403: browser lines go to VictoriaLogs only, never the DB
  const f = rec.fields ?? {};
  const path = typeof f.path === 'string' ? f.path : null;
  const status = typeof f.status === 'number' ? f.status : null;
  const isAccess = rec.context === 'Http' && status !== null;
  if (isAccess && (isHealthOrSocket(path) || isBrowserTelemetryPath(path))) return null;
  // Info lines persist only for access logs of authenticated callers, jobs and failures; anonymous 2xx/3xx never.
  if (rec.level === 'log' && !isAccess && !rec.jobName && !rec.requestId) return null;
  if (isAccess && !rec.organizationId && (status as number) < 400) return null;
  let fields: Record<string, unknown> | null = null;
  if (rec.fields) {
    try {
      const s = JSON.stringify(rec.fields);
      fields = Buffer.byteLength(s) <= APP_LOG_LIMITS.fields ? rec.fields : { truncated: true, preview: s.slice(0, 1000) };
    } catch { fields = { truncated: true }; }
  }
  const ts = new Date(rec.ts);
  return {
    ts: Number.isNaN(ts.getTime()) ? new Date() : ts, level: rec.level.slice(0, APP_LOG_LIMITS.level), source,
    context: cut(rec.context, APP_LOG_LIMITS.context), message: cut(rec.msg, APP_LOG_LIMITS.message) ?? '',
    traceId: cut(rec.requestId, APP_LOG_LIMITS.traceId), otelTraceId: isOtelTraceId(rec.traceId) ? rec.traceId.slice(0, APP_LOG_LIMITS.otelTraceId) : null, sessionId: cut(rec.sessionId, APP_LOG_LIMITS.sessionId),
    organizationId: isDecimalId(rec.organizationId) ? rec.organizationId : null,
    userId: isDecimalId(rec.userId) ? rec.userId : null,
    method: cut(typeof f.method === 'string' ? f.method : null, APP_LOG_LIMITS.method),
    path: cut(path, APP_LOG_LIMITS.path),
    status: status !== null && Number.isFinite(status) ? Math.trunc(status) : null,
    durationMs: typeof f.durationMs === 'number' && Number.isFinite(f.durationMs) ? Math.trunc(f.durationMs) : null,
    jobName: cut(rec.jobName, APP_LOG_LIMITS.jobName), stack: cut(rec.stack, APP_LOG_LIMITS.stack), fields,
  };
}

/**
 * In-memory queue between the logger hook and the DB: bounded (oldest dropped), flushed by size or interval by the
 * writer service. `push` never throws and never logs through Nest; failures go to stderr only.
 */
export class LogBuffer {
  private queue: LogRow[] = [];
  private dropped = 0;
  private lastDropReport = 0;
  private anonWindow = 0;
  private buckets = { job: 0, access: 0, other: 0 };
  private flushFn?: FlushFn;
  private source: LogSource = 'api';
  private running?: Promise<void>;
  private timer?: NodeJS.Timeout;
  onFull?: () => void;

  /** The hook passed to `new AppLogger({ onRecord })`. */
  hook(source: LogSource): (rec: LogRecord) => void {
    this.source = source;
    return (rec) => this.push(rec);
  }

  push(rec: LogRecord): void {
    try {
      const row = toRow(rec, this.source);
      if (!row) return;
      if (!row.organizationId && !this.admit(row)) return;
      if (this.queue.length >= LOG_BUFFER_MAX) { this.queue.shift(); this.drop(1); }
      this.queue.push(row);
      if (this.queue.length >= LOG_FLUSH_SIZE) void this.flush();
    } catch { /* never into the request path */ }
  }

  /** Separate per-minute buckets for org-less rows: job rows, anonymous access lines, other anonymous warn/error. */
  private admit(row: LogRow): boolean {
    const minute = Math.floor(Date.now() / 60000);
    if (minute !== this.anonWindow) { this.anonWindow = minute; this.buckets = { job: 0, access: 0, other: 0 }; }
    const kind = row.jobName ? 'job' : row.method || row.status !== null ? 'access' : 'other';
    return ++this.buckets[kind] <= ANON_LIMITS[kind];
  }

  get size(): number { return this.queue.length; }
  get droppedCount(): number { return this.dropped; }

  private drop(n: number): void {
    this.dropped += n;
    const now = Date.now();
    if (now - this.lastDropReport >= 60000) { this.lastDropReport = now; process.stderr.write(`[logs] buffer dropped ${this.dropped} rows in total\n`); }
  }

  /** Called by the writer service once the DB is available; starts the interval. */
  start(fn: FlushFn): void {
    this.flushFn = fn;
    this.timer ??= setInterval(() => void this.flush(), LOG_FLUSH_MS);
    this.timer.unref();
    void this.flush();
  }
  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    const deadline = Date.now() + 5000;
    while ((this.queue.length || this.running) && Date.now() < deadline) await this.flush();
    this.flushFn = undefined;
  }

  /** Serial: concurrent callers share the in-flight run, which drains everything queued meanwhile. A failed batch is dropped (counted), never retried in a loop. */
  flush(): Promise<void> {
    if (!this.flushFn || !this.queue.length) return this.running ?? Promise.resolve();
    this.running ??= this.drain().finally(() => { this.running = undefined; });
    return this.running;
  }

  private async drain(): Promise<void> {
    while (this.queue.length && this.flushFn) {
      const batch = this.queue.splice(0, LOG_FLUSH_SIZE);
      try { await this.flushFn(batch); } catch (e) {
        this.drop(batch.length);
        process.stderr.write(`[logs] flush failed: ${(e as Error).message?.slice(0, 200)}\n`);
        break;
      }
    }
  }
}

/** Process-wide singleton: created before Nest so startup lines are kept until the DB is ready. */
export const logBuffer = new LogBuffer();
