/**
 * OpenTelemetry SDK start (#302). Required lazily from `instrumentation.ts` only when OBSERVABILITY_ENABLED=true.
 * Traces go to VictoriaTraces over OTLP/HTTP; logs to VictoriaLogs through `log-sink.ts`. Everything is bounded and
 * drops on failure: exporter timeouts are short and no export is awaited on the request path.
 */
import { ExportResultCode } from '@opentelemetry/core';
import { redactValue } from '@dt/shared';
import { SpanKind, context, propagation, trace, type Context } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import type { SpanExporter } from '@opentelemetry/sdk-trace';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { IORedisInstrumentation } from '@opentelemetry/instrumentation-ioredis';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { SocketIoInstrumentation } from '@opentelemetry/instrumentation-socket.io';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, TracerProvider, type Span, type SpanProcessor } from '@opentelemetry/sdk-trace';
import type { ObservabilityEnv } from '../config/env';
import { setLogTraceProvider } from '../core/logging';
import { setJobContextPropagator } from '../core/queue';
import { currentContext } from '../core/request-context';
import { redactQuery, redactUrl, redactUrlAttributes } from './redact';
import { createJobPropagator, pendingJobSpans } from './job-propagator';
import { startBrowserTracer } from './browser-tracer';
import { dropWarner, installLogSink, VictoriaLogsSink, type DropWarner } from './log-sink';

/** Stamps spans started inside a request/socket/job context with the ids support people search by (`request.id` = X-Request-Id). */
class ContextAttributes implements SpanProcessor {
  onStart(span: Span, parentContext: Context): void {
    const c = currentContext();
    if (!c) return;
    // The job span starts before the job context exists (the propagator only sees the carrier); name it from its first child.
    const parent = trace.getSpan(parentContext);
    if (c.jobName && parent && pendingJobSpans.has(parent)) { pendingJobSpans.delete(parent); parent.updateName(`bullmq.job ${c.jobName}`); parent.setAttribute('job.name', c.jobName); }
    if (c.requestId) span.setAttribute('request.id', c.requestId);
    if (c.organizationId) span.setAttribute('organization.id', c.organizationId);
    if (c.userId) span.setAttribute('user.id', c.userId);
    if (c.jobName) span.setAttribute('job.name', c.jobName);
    if (c.jobId) span.setAttribute('job.id', c.jobId);
  }
  onEnd(): void { /* nothing */ }
  forceFlush(): Promise<void> { return Promise.resolve(); }
  shutdown(): Promise<void> { return Promise.resolve(); }
}

const URL_ATTRS = ['http.target', 'http.url', 'url.full'] as const;
/** Client address / user agent: personal data we never ship from server spans. */
const CLIENT_ATTRS = ['http.client_ip', 'net.peer.ip', 'client.address', 'network.peer.address', 'http.user_agent', 'user_agent.original'] as const;

/** Free text (exception message/stack, status message): query values after any `?` are blanked, then secret patterns redacted. */
const scrubText = (v: string): string => redactValue(v.replace(/\?([^\s"'<>#]+)/g, (_m, q: string) => `?${redactQuery(q)}`), { maxString: 8000 }) as string;

/**
 * Runs on EVERY span just before it ends (SDK `onEnding`, attributes still writable), so URL redaction no longer depends on a
 * response finishing: an upstream error or client abort keeps no raw query values. Also drops client IP / user agent from server spans.
 */
export class SanitizeAttributes implements SpanProcessor {
  onStart(): void { /* nothing */ }
  onEnding(span: Span): void {
    try {
      const a = span.attributes as Record<string, unknown>;
      for (const k of URL_ATTRS) if (typeof a[k] === 'string' && (a[k] as string).includes('?')) a[k] = redactUrl(a[k] as string);
      const q = a['url.query'];
      if (typeof q === 'string' && q) a['url.query'] = redactQuery(q.replace(/^\?/, ''));
      for (const k of Object.keys(a)) {
        const v = a[k];
        if (Array.isArray(v) && v.some((x) => typeof x === 'string')) a[k] = v.map((x) => (typeof x === 'string' ? scrubText(x) : x));
      }
      for (const ev of span.events) {
        const ea = ev.attributes as Record<string, unknown> | undefined;
        if (!ea) continue;
        for (const k of Object.keys(ea)) {
          const v = ea[k];
          if (typeof v === 'string') ea[k] = scrubText(v);
          else if (Array.isArray(v)) ea[k] = v.map((x) => (typeof x === 'string' ? scrubText(x) : x));
        }
      }
      if (typeof span.status.message === 'string') span.status.message = scrubText(span.status.message);
      if (span.kind === SpanKind.SERVER) for (const k of CLIENT_ATTRS) delete a[k];
    } catch { /* telemetry must never break the request */ }
  }
  onEnd(): void { /* nothing */ }
  forceFlush(): Promise<void> { return Promise.resolve(); }
  shutdown(): Promise<void> { return Promise.resolve(); }
}

/** Reports failed OTLP exports (spans dropped, never retried) through the throttled stderr warner; the result is passed on unchanged. */
export function warnOnExportFailure<T extends SpanExporter>(exporter: T, warner: DropWarner = dropWarner): T {
  const orig = exporter.export.bind(exporter);
  exporter.export = (spans, cb) => orig(spans, (r) => {
    if (r.code !== ExportResultCode.SUCCESS) warner.warn('otlp traces', spans.length);
    cb(r);
  });
  return exporter;
}

export const resourceAttributes = (service: string, env: Pick<ObservabilityEnv, 'serviceVersion' | 'deploymentEnvironment'>): Record<string, string> =>
  ({ 'service.name': service, 'service.version': env.serviceVersion, 'deployment.environment': env.deploymentEnvironment });

const IGNORED_PATH = /^\/(api\/v1\/(health|telemetry\/browser)|socket\.io)(\/|\?|$)/i;

export function startObservability(role: 'api' | 'worker', env: ObservabilityEnv): void {
  const service = `${env.serviceName}-${role}`;
  const exporter = warnOnExportFailure(new OTLPTraceExporter({ url: `${env.otlpEndpoint}/v1/traces`, timeoutMillis: env.exportTimeoutMs }));
  const provider = new TracerProvider({
    resource: resourceFromAttributes(resourceAttributes(service, env)),
    spanProcessors: [
      new ContextAttributes(),
      new SanitizeAttributes(),
      new BatchSpanProcessor({ exporter, maxQueueSize: env.queueMax, maxExportBatchSize: 256, scheduledDelayMillis: 2000, exportTimeoutMillis: env.exportTimeoutMs }),
    ],
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(provider);

  const endpointHosts = new Set([env.otlpEndpoint, env.victoriaLogsUrl].map((u) => new URL(u).host));
  registerInstrumentations({
    instrumentations: [
      new HttpInstrumentation({
        ignoreIncomingRequestHook: (req) => IGNORED_PATH.test(req.url ?? ''),
        ignoreOutgoingRequestHook: (opts) => endpointHosts.has(String(opts.host ?? opts.hostname ?? '') + (opts.port ? `:${opts.port}` : '')),
        // The access-log middleware has set X-Request-Id by the time the response ends.
        applyCustomAttributesOnSpan: (span, req, res) => {
          const rid = (res as { getHeader?: (n: string) => unknown }).getHeader?.('x-request-id');
          if (typeof rid === 'string') span.setAttribute('request.id', rid);
          const raw = (req as { url?: string; path?: string }).url ?? (req as { path?: string }).path;
          redactUrlAttributes((span as unknown as { attributes?: Record<string, unknown> }).attributes, raw?.split('#')[0].split('?')[1], (k, v) => span.setAttribute(k, v));
          const u = (req as { user?: { organizationId?: string; userId?: string } }).user;
          if (u?.organizationId) span.setAttribute('organization.id', u.organizationId);
          if (u?.userId) span.setAttribute('user.id', u.userId);
        },
      }),
      new ExpressInstrumentation(),
      // requireParentSpan: no orphan spans for background pool/polling queries outside a request or job.
      new PgInstrumentation({ requireParentSpan: true }),
      // BullMQ passes job payloads as command arguments: record the command name only.
      new IORedisInstrumentation({ requireParentSpan: true, dbStatementSerializer: (cmd) => cmd }),
      new SocketIoInstrumentation(),
    ],
  });

  // Logs: AppLogger lines get traceId/spanId; the same redacted records are shipped to VictoriaLogs.
  const activeTrace = () => {
    const sc = trace.getActiveSpan()?.spanContext();
    return sc ? { traceId: sc.traceId, spanId: sc.spanId } : undefined;
  };
  setLogTraceProvider(activeTrace);
  const sink = new VictoriaLogsSink({ ...env, service }, activeTrace);
  installLogSink(sink);

  // Queue: carry the W3C trace context in the job data; the worker runs the job as a CONSUMER span of the producing request.
  setJobContextPropagator(createJobPropagator());

  const browserProvider = role === 'api' ? startBrowserTracer(env) : undefined;

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    await Promise.allSettled([provider.shutdown(), browserProvider?.shutdown(), sink.close()]);
  };
  process.once('beforeExit', () => { void shutdown(); });
  for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => { void shutdown(); });
}
