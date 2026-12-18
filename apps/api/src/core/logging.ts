import { randomUUID } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { LoggerService, LogLevel } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { redactValue } from '@dt/shared';
import { currentContext, runWithContext, SAFE_TRACE_ID, type RequestContext } from './request-context';

const ORDER: LogLevel[] = ['error', 'warn', 'log', 'debug', 'verbose'];

/** Redacted record handed to `LoggerOptions.onRecord` (e.g. a persistence buffer). */
export interface LogRecord {
  ts: string; level: LogLevel; context?: string; msg: string;
  requestId?: string; sessionId?: string; organizationId?: string; userId?: string; jobId?: string; jobName?: string;
  /** OpenTelemetry ids of the active span, when one is active. */
  traceId?: string; spanId?: string;
  fields?: Record<string, unknown>; stack?: string;
}
export interface LoggerOptions {
  format: 'json' | 'pretty'; level: LogLevel; sink?: (line: string) => void;
  /** Called after each emitted line with the redacted record. Must be cheap; errors are swallowed; log calls made inside the hook, including after an await, are not passed to it again. */
  onRecord?: (rec: LogRecord) => void | Promise<unknown>;
}

/** Trace context of the active span (OpenTelemetry or other), added to log lines as `traceId`/`spanId`. */
export interface LogTraceContext { traceId?: string; spanId?: string }
export type LogTraceProvider = () => LogTraceContext | undefined;
let traceProvider: LogTraceProvider | undefined;
/** Register (or clear with `undefined`) the provider read on every log call. Default: none, output unchanged. */
export const setLogTraceProvider = (p: LogTraceProvider | undefined): void => { traceProvider = p; };
const currentTrace = (): LogTraceContext | undefined => {
  if (!traceProvider) return undefined;
  try {
    const t = traceProvider();
    const traceId = typeof t?.traceId === 'string' && t.traceId ? t.traceId : undefined;
    const spanId = typeof t?.spanId === 'string' && t.spanId ? t.spanId : undefined;
    return traceId || spanId ? { traceId, spanId } : undefined;
  } catch { return undefined; } // a provider must never break logging
};

const STACK_MAX = 8000;
/** Set while a hook runs (and in its async continuations) so log calls made by the hook are not re-emitted to it. */
const inHookStore = new AsyncLocalStorage<true>();

const isPlainObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x) && !(x instanceof Error);

/**
 * Nest LoggerService: one JSON object per line in prod (`ts, level, context, msg, requestId, sessionId, organizationId, userId,
 * jobId, fields?`), readable lines in dev. Context fields come from the ambient RequestContext (request, socket message or job).
 */
export class AppLogger implements LoggerService {
  private readonly max: number;
  private readonly sink: (line: string) => void;
  constructor(private readonly opts: LoggerOptions) {
    this.max = ORDER.indexOf(opts.level);
    this.sink = opts.sink ?? ((l) => process.stdout.write(`${l}\n`));
  }
  log(m: unknown, ...p: unknown[]) { this.write('log', m, p); }
  error(m: unknown, ...p: unknown[]) { this.write('error', m, p); }
  warn(m: unknown, ...p: unknown[]) { this.write('warn', m, p); }
  debug(m: unknown, ...p: unknown[]) { this.write('debug', m, p); }
  verbose(m: unknown, ...p: unknown[]) { this.write('verbose', m, p); }
  fatal(m: unknown, ...p: unknown[]) { this.write('error', m, p); }

  private write(level: LogLevel, message: unknown, rest: unknown[]) {
    if (ORDER.indexOf(level) > this.max) return;
    // Nest passes (message, ...optional, context) – last string is the context; an error stack comes as a string before it.
    // An optional plain object is structured `fields`.
    const strs = rest.filter((x): x is string => typeof x === 'string');
    const context = strs.length ? strs[strs.length - 1] : undefined;
    const rawStack = level === 'error' && strs.length > 1 ? strs[0] : undefined;
    const rawFields = rest.find(isPlainObject);
    let rawMsg: string;
    try { rawMsg = message instanceof Error ? message.message : typeof message === 'string' ? message : JSON.stringify(message) ?? String(message); } catch { rawMsg = String(message); }
    const rawErr = message instanceof Error ? message.stack : rawStack;
    const msg = redactValue(rawMsg) as string;
    const err = rawErr === undefined ? undefined : (redactValue(rawErr, { maxString: STACK_MAX }) as string);
    const fields = rawFields ? (redactValue(rawFields) as Record<string, unknown>) : undefined;
    const c: RequestContext = currentContext() ?? {};
    const ts = new Date().toISOString();
    const tr = currentTrace();
    if (this.opts.format === 'json') {
      const line: Record<string, unknown> = { ts, level, context, msg };
      for (const k of ['requestId', 'sessionId', 'organizationId', 'userId', 'jobId', 'jobName'] as const) if (c[k]) line[k] = c[k];
      if (tr?.traceId) line.traceId = tr.traceId;
      if (tr?.spanId) line.spanId = tr.spanId;
      if (fields) line.fields = fields;
      if (err) line.stack = err;
      this.sink(JSON.stringify(line));
    } else {
      const tags = [c.requestId && `req=${c.requestId}`, c.organizationId && `org=${c.organizationId}`, c.jobId && `job=${c.jobId}`, tr?.traceId && `trace=${tr.traceId}`, tr?.spanId && `span=${tr.spanId}`].filter(Boolean).join(' ');
      this.sink(`${ts} ${level.toUpperCase().padEnd(7)} [${context ?? '-'}] ${msg}${tags ? ` (${tags})` : ''}${fields ? ` ${JSON.stringify(fields)}` : ''}${err ? `\n${err}` : ''}`);
    }
    this.emitRecord({ ts, level, context, msg, requestId: c.requestId, sessionId: c.sessionId, organizationId: c.organizationId, userId: c.userId, jobId: c.jobId, jobName: c.jobName, traceId: tr?.traceId, spanId: tr?.spanId, fields, stack: err });
  }

  private emitRecord(rec: LogRecord) {
    const hook = this.opts.onRecord;
    if (!hook || inHookStore.getStore()) return; // a hook that logs (sync or after an await) must not recurse
    try {
      const r = inHookStore.run(true, () => hook(rec));
      if (r && typeof (r as Promise<unknown>).catch === 'function') (r as Promise<unknown>).catch(() => undefined);
    } catch { /* the hook must never break the request path */ }
  }
}

/**
 * Express middleware: assigns/propagates `X-Request-Id` (client value kept only if it looks like an id), opens the
 * request context (guards add organizationId/userId after the JWT is verified) and logs one access line per response.
 */
export function requestContextMiddleware(log: Pick<LoggerService, 'log'>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const hdr = req.headers['x-request-id'];
    const requestId = typeof hdr === 'string' && SAFE_TRACE_ID.test(hdr) ? hdr : randomUUID();
    const sh = req.headers['x-session-id'];
    const sessionId = typeof sh === 'string' && SAFE_TRACE_ID.test(sh) ? sh : undefined;
    res.setHeader('X-Request-Id', requestId);
    const started = Date.now();
    runWithContext({ requestId, sessionId }, next);
    res.on('finish', () => {
      const org = (req as { user?: { organizationId?: string; userId?: string } }).user;
      const durationMs = Date.now() - started;
      const path = req.originalUrl.split('?')[0];
      runWithContext({ requestId, sessionId, organizationId: org?.organizationId, userId: org?.userId }, () =>
        log.log(`${req.method} ${path} ${res.statusCode} ${durationMs}ms`, { method: req.method, path, status: res.statusCode, durationMs }, 'Http'));
    });
  };
}
