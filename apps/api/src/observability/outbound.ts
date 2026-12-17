import { Logger } from '@nestjs/common';
import { SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';

/** Fixed, caller-supplied description of an outbound call. Nothing here may carry secrets or user data. */
export interface OutboundMeta {
  /** 'vendor' | 'llm' | 'github' | 'github:app-token' ... */
  target: string;
  /** Static path with ids replaced by placeholders, supplied by the caller. Must be a static literal: never built from ids, URLs or user data, never derived from the URL; "unknown" when omitted. */
  pathTemplate?: string;
  /** 0-based retry counter of the logical call; reported 1-based. */
  attempt?: number;
}

const log = new Logger('Outbound');
const tracer = () => trace.getTracer('dtsolar-outbound');

/**
 * Global `fetch` with one CLIENT span and one structured log line per attempt. Only the host, the path template, method,
 * status, duration, attempt and error class are recorded: never the full URL, query, headers, body or tokens.
 * Resolves/rejects exactly as `fetch` does. No trace context is sent to the third party.
 */
export async function tracedFetch(meta: OutboundMeta, url: string, init: RequestInit): Promise<Response> {
  let host = 'unknown';
  const template = meta.pathTemplate ?? 'unknown';
  try { host = new URL(url).host; } catch { /* keep placeholders */ }
  const method = (init.method ?? 'GET').toUpperCase();
  const attempt = (meta.attempt ?? 0) + 1;
  const span = tracer().startSpan(`${method} ${meta.target}`, {
    kind: SpanKind.CLIENT,
    attributes: {
      'peer.service': meta.target, 'http.request.method': method, 'url.template': template, 'server.address': host, 'outbound.attempt': attempt,
    },
  });
  const started = Date.now();
  let status: number | undefined;
  let errorClass: string | undefined;
  try {
    const res = await fetch(url, init);
    status = res.status;
    span.setAttribute('http.response.status_code', status);
    if (!res.ok) { errorClass = `HTTP_${status}`; span.setAttribute('error.type', errorClass); span.setStatus({ code: SpanStatusCode.ERROR }); }
    return res;
  } catch (e) {
    errorClass = (e as Error)?.name || 'Error';
    span.setAttribute('error.type', errorClass);
    span.setStatus({ code: SpanStatusCode.ERROR });
    throw e;
  } finally {
    const durationMs = Date.now() - started;
    span.end();
    const line = { target: meta.target, method, template, host, status, durationMs, attempt, errorClass };
    try { (errorClass ? log.warn : log.log).call(log, `${method} ${meta.target} ${template} ${status ?? errorClass} ${durationMs}ms`, line); } catch { /* telemetry never throws */ }
  }
}

/** GitHub REST path → template: `/repos/:owner/:repo/...`, `/app/installations/:id/...`, whole all-digit segments → `:n`, query dropped. */
export function githubPathTemplate(path: string): string {
  const seg = path.split('?')[0].split('/');
  if (seg[1] === 'repos') { if (seg[2] !== undefined) seg[2] = ':owner'; if (seg[3] !== undefined) seg[3] = ':repo'; }
  if (seg[1] === 'app' && seg[2] === 'installations' && seg[3] !== undefined) seg[3] = ':id';
  return seg.map((x, i) => (i > 1 && /^\d+$/.test(x) ? ':n' : x)).join('/');
}
