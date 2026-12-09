import { randomUUID } from 'node:crypto';
import type { LoggerService, LogLevel } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { currentContext, runWithContext } from './request-context';

const ORDER: LogLevel[] = ['error', 'warn', 'log', 'debug', 'verbose'];
const SAFE_REQUEST_ID = /^[\w.:-]{8,64}$/;

export interface LoggerOptions { format: 'json' | 'pretty'; level: LogLevel; sink?: (line: string) => void }

/**
 * Nest LoggerService: one JSON object per line in prod (`ts, level, context, msg, requestId, organizationId, userId,
 * jobId`), readable lines in dev. Context fields come from the ambient RequestContext (request, socket message or job).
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
    const strs = rest.filter((x): x is string => typeof x === 'string');
    const context = strs.length ? strs[strs.length - 1] : undefined;
    const stack = level === 'error' && strs.length > 1 ? strs[0] : undefined;
    const msg = message instanceof Error ? message.message : typeof message === 'string' ? message : JSON.stringify(message);
    const err = message instanceof Error ? message.stack : stack;
    const c = currentContext() ?? {};
    if (this.opts.format === 'json') {
      const line: Record<string, unknown> = { ts: new Date().toISOString(), level, context, msg };
      for (const k of ['requestId', 'organizationId', 'userId', 'jobId', 'jobName'] as const) if (c[k]) line[k] = c[k];
      if (err) line.stack = err;
      this.sink(JSON.stringify(line));
    } else {
      const tags = [c.requestId && `req=${c.requestId}`, c.organizationId && `org=${c.organizationId}`, c.jobId && `job=${c.jobId}`].filter(Boolean).join(' ');
      this.sink(`${new Date().toISOString()} ${level.toUpperCase().padEnd(7)} [${context ?? '-'}] ${msg}${tags ? ` (${tags})` : ''}${err ? `\n${err}` : ''}`);
    }
  }
}

/**
 * Express middleware: assigns/propagates `X-Request-Id` (client value kept only if it looks like an id), opens the
 * request context (guards add organizationId/userId after the JWT is verified) and logs one access line per response.
 */
export function requestContextMiddleware(log: Pick<LoggerService, 'log'>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const hdr = req.headers['x-request-id'];
    const requestId = typeof hdr === 'string' && SAFE_REQUEST_ID.test(hdr) ? hdr : randomUUID();
    res.setHeader('X-Request-Id', requestId);
    const started = Date.now();
    runWithContext({ requestId }, next);
    res.on('finish', () => {
      const org = (req as { user?: { organizationId?: string; userId?: string } }).user;
      runWithContext({ requestId, organizationId: org?.organizationId, userId: org?.userId }, () =>
        log.log(`${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${Date.now() - started}ms`, 'Http'));
    });
  };
}
