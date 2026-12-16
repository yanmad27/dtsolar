/**
 * OpenTelemetry SDK start (#302). Required lazily from `instrumentation.ts` only when OBSERVABILITY_ENABLED=true.
 * Traces go to VictoriaTraces over OTLP/HTTP; logs to VictoriaLogs through `log-sink.ts`. Everything is bounded and
 * drops on failure: exporter timeouts are short and no export is awaited on the request path.
 */
import { context, propagation, trace, type Context } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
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
import { redactUrlAttributes } from './redact';
import { createJobPropagator, pendingJobSpans } from './job-propagator';
import { installLogSink, VictoriaLogsSink } from './log-sink';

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

const IGNORED_PATH = /^\/(api\/v1\/health|socket\.io)(\/|\?|$)/;

export function startObservability(role: 'api' | 'worker', env: ObservabilityEnv): void {
  const service = `${env.serviceName}-${role}`;
  const exporter = new OTLPTraceExporter({ url: `${env.otlpEndpoint}/v1/traces`, timeoutMillis: env.exportTimeoutMs });
  const provider = new TracerProvider({
    resource: resourceFromAttributes({ 'service.name': service }),
    spanProcessors: [
      new ContextAttributes(),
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

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    await Promise.allSettled([provider.shutdown(), sink.close()]);
  };
  process.once('beforeExit', () => { void shutdown(); });
  for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => { void shutdown(); });
}
