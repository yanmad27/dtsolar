import type { ObservabilityEnv } from '../config/env';
import type { LogRecord } from '../core/logging';

/**
 * Throttled stderr warning for dropped telemetry. Deliberately not through Nest/VictoriaLogs (that would feed the failing path);
 * at most one line per `intervalMs` however many exports or batches fail.
 */
export class DropWarner {
  private last = -Infinity;
  private suppressed = 0;
  constructor(private readonly write: (line: string) => void = (l) => { process.stderr.write(l); }, private readonly now: () => number = Date.now, private readonly intervalMs = 60_000) {}
  warn(source: string, count = 1): void {
    this.suppressed += count;
    const t = this.now();
    if (t - this.last < this.intervalMs) return;
    this.last = t;
    const n = this.suppressed;
    this.suppressed = 0;
    try { this.write(`[observability] WARN telemetry dropped (${source}): ${n} item(s) since last warning; backend unreachable or slow\n`); } catch { /* best effort */ }
  }
}
export const dropWarner = new DropWarner();

/** Reads the active trace context synchronously; injected by the bootstrap so this file stays free of OpenTelemetry imports. */
export type ActiveTrace = () => { traceId?: string; spanId?: string } | undefined;
export type RecordHook = (rec: LogRecord) => void;
type Fetch = (url: string, init: { method: string; body: string; headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean }>;

/** One VictoriaLogs JSON line from an already-redacted AppLogger record (`request.id` mirrors X-Request-Id, "Mã theo dõi"). */
export function toVictoriaLine(rec: LogRecord, service: string, trace?: { traceId?: string; spanId?: string }): Record<string, unknown> {
  const line: Record<string, unknown> = { _time: rec.ts, _msg: rec.msg, service, level: rec.level };
  const put = (k: string, v: unknown) => { if (v !== undefined && v !== '') line[k] = v; };
  put('context', rec.context);
  put('traceId', trace?.traceId); put('spanId', trace?.spanId);
  put('request.id', rec.requestId); put('sessionId', rec.sessionId);
  put('organizationId', rec.organizationId); put('userId', rec.userId);
  put('jobId', rec.jobId); put('jobName', rec.jobName);
  put('fields', rec.fields); put('stack', rec.stack);
  return line;
}

/**
 * Bounded, best-effort shipper to VictoriaLogs (`/insert/jsonline`). `push` never blocks, never throws and never logs through
 * Nest; a failed or timed-out batch is dropped (not retried) and the queue drops its oldest records beyond `queueMax`.
 */
export class VictoriaLogsSink {
  private queue: string[] = [];
  private inFlight?: Promise<void>;
  private timer?: NodeJS.Timeout;
  dropped = 0;
  constructor(
    private readonly opts: Pick<ObservabilityEnv, 'victoriaLogsUrl' | 'exportTimeoutMs' | 'queueMax'> & { service: string },
    private readonly activeTrace: ActiveTrace,
    private readonly send: Fetch = (url, init) => fetch(url, init),
    private readonly batchSize = 200,
    private readonly flushMs = 1000,
    private readonly warner: DropWarner = dropWarner,
  ) {}

  readonly hook: RecordHook = (rec) => {
    try {
      let trace: ReturnType<ActiveTrace>;
      try { trace = this.activeTrace(); } catch { /* no trace id then */ }
      this.queue.push(JSON.stringify(toVictoriaLine(rec, this.opts.service, trace)));
      if (this.queue.length > this.opts.queueMax) { const n = this.queue.length - this.opts.queueMax; this.dropped += n; this.warner.warn('victorialogs queue full', n); this.queue.splice(0, this.queue.length - this.opts.queueMax); }
      this.schedule();
    } catch { /* never break the request path */ }
  };

  /** Flush now when a full batch is waiting, else arm the interval timer; a batch already in flight is picked up by its `finally`. */
  private schedule(): void {
    if (!this.queue.length || this.inFlight) return;
    if (this.queue.length >= this.batchSize) void this.flush();
    else if (!this.timer) { this.timer = setTimeout(() => { this.timer = undefined; void this.flush(); }, this.flushMs); this.timer.unref(); }
  }

  /** Sends one batch; resolves (never rejects) once it succeeded, failed or timed out. */
  flush(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (!this.queue.length) return Promise.resolve();
    const batch = this.queue.splice(0, this.batchSize);
    const url = `${this.opts.victoriaLogsUrl}/insert/jsonline?_stream_fields=service&_msg_field=_msg&_time_field=_time`;
    this.inFlight = (async () => {
      try {
        const res = await this.send(url, { method: 'POST', body: `${batch.join('\n')}\n`, headers: { 'content-type': 'application/stream+json' }, signal: AbortSignal.timeout(this.opts.exportTimeoutMs) });
        if (!res.ok) { this.dropped += batch.length; this.warner.warn('victorialogs', batch.length); }
      } catch { this.dropped += batch.length; this.warner.warn('victorialogs', batch.length); }
    })().finally(() => { this.inFlight = undefined; this.schedule(); }); // records that arrived meanwhile must not be stranded
    return this.inFlight;
  }

  /** Best-effort drain for shutdown (bounded by the per-request timeout). */
  async close(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = undefined; }
    for (let i = 0; i < 5 && (this.queue.length || this.inFlight); i++) await this.flush();
  }
}

/** Process-wide sink, set by the bootstrap only when observability is enabled. */
let active: VictoriaLogsSink | undefined;
export const installLogSink = (s: VictoriaLogsSink | undefined): void => { active = s; };
/** `undefined` when observability is off, so callers compose it away at zero cost. */
export const observabilityLogHook = (): RecordHook | undefined => active?.hook;

/** Calls every defined hook in order; one hook failing never skips the next. Returns `undefined` when there is none. */
export function combineHooks(...hooks: Array<((rec: LogRecord) => void | Promise<unknown>) | undefined>): ((rec: LogRecord) => void | Promise<unknown>) | undefined {
  const list = hooks.filter((h): h is NonNullable<typeof h> => !!h);
  if (list.length <= 1) return list[0];
  return (rec) => {
    for (const h of list) { try { const r = h(rec); if (r && typeof (r as Promise<unknown>).catch === 'function') (r as Promise<unknown>).catch(() => undefined); } catch { /* isolated */ } }
  };
}
