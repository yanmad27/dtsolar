/**
 * Browser telemetry tracer (#403): a SEPARATE, non-global TracerProvider (`service.name=dtsolar-browser`) with its own
 * bounded BatchSpanProcessor, so browser volume can never evict api spans. Never registered globally; callers use the tracer directly.
 */
import { BatchSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { resourceFromAttributes } from '@opentelemetry/resources';
import type { Tracer } from '@opentelemetry/api';
import type { ObservabilityEnv } from '../config/env';
import { SanitizeAttributes, resourceAttributes, warnOnExportFailure } from './bootstrap';

export const BROWSER_SERVICE_NAME = 'dtsolar-browser';

let current: TracerProvider | undefined;

/** Create the provider (idempotent). Returns it so the caller can shut it down with the main one. */
export function startBrowserTracer(env: ObservabilityEnv): TracerProvider {
  if (current) return current;
  const exporter = warnOnExportFailure(new OTLPTraceExporter({ url: `${env.otlpEndpoint}/v1/traces`, timeoutMillis: env.exportTimeoutMs }));
  current = new TracerProvider({
    resource: resourceFromAttributes(resourceAttributes(BROWSER_SERVICE_NAME, env)),
    spanProcessors: [
      new SanitizeAttributes(),
      new BatchSpanProcessor({ exporter, maxQueueSize: env.queueMax, maxExportBatchSize: 256, scheduledDelayMillis: 2000, exportTimeoutMillis: env.exportTimeoutMs }),
    ],
  });
  return current;
}

/** The browser tracer, or undefined when observability is off (the intake then only validates and drops). */
export const browserTracer = (): Tracer | undefined => current?.getTracer('dtsolar-browser');
