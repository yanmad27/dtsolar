/** Starts OpenTelemetry in the Next server (#393). Loaded lazily by instrumentation.ts only when OBSERVABILITY_ENABLED. */
import { context, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { suppressTracing, W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { registerInstrumentations } from '@opentelemetry/instrumentation';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { VictoriaLogsSink } from './log-sink';
import { redactUrlAttributes } from './redact';

const int = (v: string | undefined, d: number, lo: number, hi: number) => { const n = Number.parseInt(v ?? '', 10); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const url = (v: string | undefined, d: string) => { try { return new URL(v?.trim() || d).toString().replace(/\/$/, ''); } catch { return d; } };
const PROXIED = /^\/api(\/|\?|$)/;
const IGNORED = /^\/(api\/v1\/health|_next\/|favicon\.ico)/;

export function startWebObservability(e: NodeJS.ProcessEnv): void {
  const otlp = url(e.OTEL_EXPORTER_OTLP_ENDPOINT, 'http://127.0.0.1:10428/insert/opentelemetry');
  const logsUrl = url(e.VICTORIALOGS_URL, 'http://127.0.0.1:9428');
  const base = /^[\w.-]{1,60}$/.test(e.OTEL_SERVICE_NAME?.trim() ?? '') ? (e.OTEL_SERVICE_NAME as string).trim() : 'dtsolar';
  const service = `${base}-web`;
  const timeoutMs = int(e.OTEL_EXPORT_TIMEOUT_MS, 2000, 100, 30_000);
  const queueMax = int(e.OTEL_QUEUE_MAX, 2048, 16, 100_000);

  const provider = new TracerProvider({
    resource: resourceFromAttributes({ 'service.name': service }),
    spanProcessors: [new BatchSpanProcessor({ exporter: new OTLPTraceExporter({ url: `${otlp}/v1/traces`, timeoutMillis: timeoutMs }), maxQueueSize: queueMax, maxExportBatchSize: 256, scheduledDelayMillis: 2000, exportTimeoutMillis: timeoutMs })],
  });
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(provider);

  const sink = new VictoriaLogsSink({ url: logsUrl, timeoutMs, queueMax }, (u, i) => context.with(suppressTracing(context.active()), () => fetch(u, i))); // Next patches fetch: do not trace our own log shipping
  const endpointHosts = new Set([otlp, logsUrl].map((u) => new URL(u).host));

  registerInstrumentations({
    instrumentations: [
      new HttpInstrumentation({
        // Only the proxied /api traffic is traced; pages/static assets stay out (cost and noise).
        ignoreIncomingRequestHook: (req) => !PROXIED.test(req.url ?? '') || IGNORED.test(req.url ?? ''),
        ignoreOutgoingRequestHook: (o) => endpointHosts.has(String(o.host ?? o.hostname ?? '') + (o.port ? `:${o.port}` : '')),
        // Never record Cookie / Authorization: request headers are not captured, and only query NAMES are kept.
        applyCustomAttributesOnSpan: (span, req, res) => {
          const raw = (req as { url?: string; path?: string }).url ?? (req as { path?: string }).path ?? '';
          redactUrlAttributes((span as unknown as { attributes?: Record<string, unknown> }).attributes, raw.split('#')[0].split('?')[1], (k, v) => span.setAttribute(k, v));
          const h = (n: string) => { const v = (req as { headers?: Record<string, unknown> }).headers?.[n]; return typeof v === 'string' ? v.slice(0, 64) : undefined; };
          const rid = h('x-request-id');
          if (rid) span.setAttribute('request.id', rid);
          if (typeof (res as { setHeader?: unknown }).setHeader !== 'function') return; // outgoing client span: spans only, no log line
          const status = (res as { statusCode: number }).statusCode;
          const sc = span.spanContext();
          const line = { _time: new Date().toISOString(), _msg: status >= 500 ? 'api proxy failed' : 'api proxied', service, level: status >= 500 ? 'error' : 'info', 'request.id': rid, sessionId: h('x-session-id'), traceId: sc.traceId, spanId: sc.spanId, fields: { method: (req as { method?: string }).method, path: raw.split('#')[0].split('?')[0], status } };
          try { process.stdout.write(`${JSON.stringify(line)}\n`); } catch { /* ignore */ }
          sink.push(line);
        },
      }),
    ],
  });
  for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => { void sink.flush(); void provider.shutdown(); });
}
