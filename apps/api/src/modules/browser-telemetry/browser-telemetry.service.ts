import { Inject, Injectable, Logger } from '@nestjs/common';
import { ROOT_CONTEXT, SpanKind, SpanStatusCode, TraceFlags, trace, type Attributes, type Context } from '@opentelemetry/api';
import { BROWSER_TELEMETRY_LIMITS as L, BROWSER_TELEMETRY_LOG_CONTEXT, redactString, sanitizeUrl } from '@dt/shared';
import { APP_ENV } from '../../config/config.module';
import type { AppEnv } from '../../config/env';
import { currentContext } from '../../core/request-context';
import { browserTracer } from '../../observability/browser-tracer';
import type { BrowserTelemetryBatchDto, BrowserTelemetryEventDto as Ev } from './browser-telemetry.dto';
import { BrowserTelemetryLimiter } from './browser-telemetry-limiter';

/** Log field names for the browser ids. `browserTraceId` would be masked by core redaction (32 hex); only `traceId`/`spanId` keys are exempt (accepted on #403). */
export const LOG_TRACE_ID_FIELD = 'traceId';
export const LOG_SPAN_ID_FIELD = 'spanId';
/** The DTO already caps fields far below this; it only bounds work if scrubText is called with something else. */
const SCRUB_INPUT_CAP = 4000;
const URL_IN_TEXT = /\b[a-z][a-z0-9+.-]*:\/\/[^\s)'"<>]+/gi;

/** Redact secrets and sanitise every URL inside free browser text; capped. */
export const scrubText = (s: string, max: number): string =>
  redactString(s.slice(0, SCRUB_INPUT_CAP).replace(URL_IN_TEXT, (u) => sanitizeUrl(u)), { pii: true, maxLen: SCRUB_INPUT_CAP }).slice(0, max); // redact first, then cut
/** Route / api path templates: no query string, no hash. */
const scrubPath = (s: string, max: number): string => scrubText(s.split(/[?#]/)[0], max);

/**
 * Turns an authenticated batch into spans (service dtsolar-browser) and structured warn logs. Nothing is stored; nothing is awaited
 * except the Redis counters, and every failure after validation is swallowed so the endpoint answers 204.
 */
@Injectable()
export class BrowserTelemetryService {
  private readonly log = new Logger(BROWSER_TELEMETRY_LOG_CONTEXT);
  constructor(@Inject(APP_ENV) private readonly env: AppEnv, private readonly limiter: BrowserTelemetryLimiter) {}

  async ingest(orgId: string, userId: string, batch: BrowserTelemetryBatchDto, now = Date.now(), random: () => number = Math.random): Promise<void> {
    const c = this.env.browserTelemetry;
    if (!c.enabled) return;
    const events = batch.events.filter((e) => e.kind !== 'page_load' || random() * 100 < c.pageLoadSamplePercent);
    await this.limiter.consumeEvents(orgId, userId, events.length, now); // 429 propagates; at least 1, charged after sampling
    try {
      const tracer = browserTracer();
      const ctx = currentContext();
      for (const e of events) {
        try {
          const base: Attributes = { 'browser.kind': e.kind };
          if (ctx?.organizationId) base['organization.id'] = ctx.organizationId;
          if (ctx?.userId) base['user.id'] = ctx.userId;
          if (ctx?.sessionId) base['session.id'] = ctx.sessionId;
          if (e.route) base['browser.route'] = scrubPath(e.route, L.route);
          if (e.requestId) base['browser.request.id'] = scrubText(e.requestId, L.requestId);
          const at = this.clampTs(e.ts, now);
          const attrs = { ...base, ...this.kindAttributes(e) };
          if (tracer) this.emitSpan(tracer, e, attrs, at, now);
          if (e.kind !== 'page_load') this.emitLog(e);
        } catch { /* one bad event never costs the batch */ }
      }
    } catch { /* telemetry is best effort */ }
  }

  /** `ts` clamped to ±10 min of now; an unparsable value (validated already) falls back to now. */
  clampTs(ts: string, now: number): number {
    const t = Date.parse(ts);
    if (Number.isNaN(t)) return now;
    return Math.min(now + L.tsSkewMs, Math.max(now - L.tsSkewMs, t));
  }

  private kindAttributes(e: Ev): Attributes {
    const a: Attributes = {};
    if (e.kind === 'page_load') {
      if (e.ttfbMs !== undefined) a['browser.ttfb_ms'] = e.ttfbMs;
      if (e.domContentLoadedMs !== undefined) a['browser.dcl_ms'] = e.domContentLoadedMs;
      if (e.loadMs !== undefined) a['browser.load_ms'] = e.loadMs;
      if (e.lcpMs !== undefined) a['browser.lcp_ms'] = e.lcpMs;
    } else if (e.kind === 'js_error') {
      a['exception.type'] = scrubText(e.name ?? 'Error', L.name);
      a['exception.message'] = scrubText(e.message ?? '', L.message);
      if (e.frames?.length) a['exception.stacktrace'] = this.frames(e).join('\n');
      if (e.count) a['browser.error.count'] = e.count;
    } else {
      a['http.request.method'] = (e.method ?? '').toUpperCase().slice(0, L.method);
      a['browser.api.path'] = scrubPath(e.path ?? '', L.path);
      if (e.status !== undefined) a['http.response.status_code'] = e.status;
      if (e.errorClass) a['error.type'] = scrubText(e.errorClass, L.errorClass);
      if (e.durationMs !== undefined) a['browser.duration_ms'] = e.durationMs;
    }
    return a;
  }

  private frames(e: Ev): string[] { return (e.frames ?? []).slice(0, L.frames).map((f) => scrubText(f, L.frame)); }

  private emitSpan(tracer: ReturnType<typeof trace.getTracer>, e: Ev, attrs: Attributes, at: number, now: number): void {
    let parent: Context = ROOT_CONTEXT;
    if (e.traceId && e.spanId) parent = trace.setSpanContext(ROOT_CONTEXT, { traceId: e.traceId, spanId: e.spanId, traceFlags: TraceFlags.SAMPLED, isRemote: true });
    const clampDur = (d: number | undefined) => Math.max(0, Math.min(d ?? 0, L.maxDurationMs));
    // ts is the COMPLETION time of every kind: spans with a duration run from ts - duration to ts (start clamped), others are instants at ts.
    const dur = e.kind === 'page_load' ? e.loadMs : e.kind === 'fetch_error' ? e.durationMs : 0;
    const start = Math.max(now - L.tsSkewMs - L.maxDurationMs, at - clampDur(dur));
    const end = at;
    const span = tracer.startSpan(`browser.${e.kind}`, { startTime: start, kind: e.kind === 'fetch_error' ? SpanKind.CLIENT : SpanKind.INTERNAL, attributes: attrs }, parent);
    if (e.kind !== 'page_load') span.setStatus({ code: SpanStatusCode.ERROR });
    span.end(end);
  }

  private emitLog(e: Ev): void {
    const fields: Record<string, unknown> = { kind: e.kind };
    if (e.traceId) fields[LOG_TRACE_ID_FIELD] = e.traceId;
    if (e.spanId) fields[LOG_SPAN_ID_FIELD] = e.spanId;
    if (e.route) fields.route = scrubPath(e.route, L.route);
    if (e.kind === 'js_error') {
      fields.name = scrubText(e.name ?? 'Error', L.name);
      fields.message = scrubText(e.message ?? '', L.message);
      fields.frames = this.frames(e);
      if (e.count) fields.count = e.count;
    } else if (e.kind === 'fetch_error') {
      fields.method = (e.method ?? '').toUpperCase().slice(0, L.method);
      fields.path = scrubPath(e.path ?? '', L.path);
      if (e.status !== undefined) fields.status = e.status;
      if (e.errorClass) fields.errorClass = scrubText(e.errorClass, L.errorClass);
      if (e.durationMs !== undefined) fields.durationMs = e.durationMs;
      if (e.requestId) fields.browserRequestId = scrubText(e.requestId, L.requestId);
    }
    this.log.warn(`browser ${e.kind}`, fields);
  }
}
