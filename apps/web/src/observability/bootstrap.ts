/** Starts OpenTelemetry in the Next server (#393). Loaded lazily by instrumentation.ts only when OBSERVABILITY_ENABLED. */
import { context, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { ExportResultCode, suppressTracing, W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, ParentBasedSampler, TracerProvider, type SpanExporter } from '@opentelemetry/sdk-trace';
import { IGNORED, PROXIED } from './filters';
import { SanitizeSpans, untracedSampler } from './span-processors';
import { dropWarner, type DropWarner } from './drop-warner';
import { VictoriaLogsSink } from './log-sink';

const int = (v: string | undefined, d: number, lo: number, hi: number) => { const n = Number.parseInt(v ?? '', 10); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const url = (v: string | undefined, d: string) => { try { return new URL(v?.trim() || d).toString().replace(/\/$/, ''); } catch { return d; } };
let started = false;

/** Reports failed OTLP exports (spans dropped, never retried) through the throttled stderr warner; the result is passed on unchanged. */
export function warnOnExportFailure<T extends SpanExporter>(exporter: T, warner: DropWarner = dropWarner): T {
  const orig = exporter.export.bind(exporter);
  exporter.export = (spans, cb) => orig(spans, (r) => {
    if (r.code !== ExportResultCode.SUCCESS) warner.warn('otlp traces', spans.length);
    cb(r);
  });
  return exporter;
}

export function startWebObservability(e: NodeJS.ProcessEnv): void {
  if (started) return;
  started = true;
  const otlp = url(e.OTEL_EXPORTER_OTLP_ENDPOINT, 'http://127.0.0.1:10428/insert/opentelemetry');
  const logsUrl = url(e.VICTORIALOGS_URL, 'http://127.0.0.1:9428');
  const base = /^[\w.-]{1,60}$/.test(e.OTEL_SERVICE_NAME?.trim() ?? '') ? (e.OTEL_SERVICE_NAME as string).trim() : 'dtsolar';
  const service = `${base}-web`;
  const timeoutMs = int(e.OTEL_EXPORT_TIMEOUT_MS, 2000, 100, 30_000);
  const queueMax = int(e.OTEL_QUEUE_MAX, 2048, 16, 100_000);

  const provider = new TracerProvider({
    resource: resourceFromAttributes({ 'service.name': service }),
    sampler: new ParentBasedSampler({ root: untracedSampler, remoteParentSampled: untracedSampler }), // an inbound sampled traceparent must not bypass the static/health filter
    spanProcessors: [new SanitizeSpans(), new BatchSpanProcessor({ exporter: warnOnExportFailure(new OTLPTraceExporter({ url: `${otlp}/v1/traces`, timeoutMillis: timeoutMs })), maxQueueSize: queueMax, maxExportBatchSize: 256, scheduledDelayMillis: 2000, exportTimeoutMillis: timeoutMs })],
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(provider);

  const sink = new VictoriaLogsSink({ url: logsUrl, timeoutMs, queueMax }, (u, i) => context.with(suppressTracing(context.active()), () => fetch(u, i))); // Next patches fetch: do not trace our own log shipping
  const endpointHosts = new Set([otlp, logsUrl].map((u) => new URL(u).host));

  registerInstrumentations({
    instrumentations: [
      new HttpInstrumentation({
        // Pages, RSC and /api are traced; static assets, public files, socket.io and health checks are not.
        ignoreIncomingRequestHook: (req) => IGNORED(req.url ?? ''),
        ignoreOutgoingRequestHook: (o) => endpointHosts.has(String(o.host ?? o.hostname ?? '') + (o.port ? `:${o.port}` : '')),
        // Request headers (Cookie/Authorization) are not captured; query/IP/UA redaction is the SanitizeSpans processor's job.
        applyCustomAttributesOnSpan: (span, req, res) => {
          const raw = (req as { url?: string; path?: string }).url ?? (req as { path?: string }).path ?? '';
          const h = (n: string) => { const v = (req as { headers?: Record<string, unknown> }).headers?.[n]; return typeof v === 'string' ? v.slice(0, 64) : undefined; };
          const rid = h('x-request-id');
          if (rid) span.setAttribute('request.id', rid);
          // Log only incoming /api requests (the proxy hop): not pages, not the outgoing client span.
          if (typeof (res as { setHeader?: unknown }).setHeader !== 'function' || !PROXIED.test(raw)) return;
          const status = (res as { statusCode: number }).statusCode;
          const sc = span.spanContext();
          const line = { _time: new Date().toISOString(), _msg: status >= 500 ? 'api proxy failed' : 'api proxied', service, level: status >= 500 ? 'error' : 'info', 'request.id': rid, sessionId: h('x-session-id'), traceId: sc.traceId, spanId: sc.spanId, fields: { method: (req as { method?: string }).method, path: raw.split('#')[0].split('?')[0], status } };
          try { process.stdout.write(`${JSON.stringify(line)}\n`); } catch { /* ignore */ }
          sink.push(line);
        },
      }),
    ],
  });
  // Best-effort flush on a natural exit only: no SIGTERM listener (it could block Next's own shutdown). The last ~2 s of spans
  // and ~1 s of log lines can be lost on a hard stop.
  process.once('beforeExit', () => { void sink.flush(); void provider.shutdown(); });
}
