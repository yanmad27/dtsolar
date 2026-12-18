import { context, propagation, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace, type Span, type SpanContext } from '@opentelemetry/api';
import type { JobContextPropagator, JobSpanInfo } from '../core/queue';
import { readObservabilityEnv } from '../config/env';

/** Job spans waiting for their name (the job context only exists once the handler runs, after `extract` started the span). */
export const pendingJobSpans = new WeakSet<Span>();

/** Span context of the job span per carrier object: the handler, the completed and the failed listener of one attempt share it. */
const jobSpanContexts = new WeakMap<object, SpanContext>();

/**
 * Carries the W3C trace context in the BullMQ job data (`traceCarrier`). The worker runs the job inside a CONSUMER span whose
 * parent is the span that was active when the job was enqueued, so api and worker spans share one trace.
 */
export function createJobPropagator(opts: { traceScheduledJobs?: boolean } = {}): JobContextPropagator {
  const traceScheduled = opts.traceScheduledJobs ?? readObservabilityEnv().traceScheduledJobs;
  const tracer = trace.getTracer('dtsolar.queue');
  return {
    inject: () => { const c: Record<string, string> = {}; propagation.inject(context.active(), c); return c; },
    extract: <T>(carrier: Record<string, string>, run: () => T, info?: JobSpanInfo): T => {
      // Scheduled/repeatable jobs have no carrier: they get a root span (unless switched off) keyed by the job object so
      // the handler and the completed/failed listeners of one attempt share it.
      if (info?.carrierless && !traceScheduled) return run();
      const key = info?.key ?? carrier;
      const known = jobSpanContexts.get(key);
      // Listeners (completed/failed) of an attempt whose job span already exists: same ids in their logs, no empty extra span.
      if (known) return context.with(trace.setSpanContext(ROOT_CONTEXT, known), run);
      const parent = info?.carrierless ? ROOT_CONTEXT : propagation.extract(ROOT_CONTEXT, carrier);
      const span = tracer.startSpan('bullmq.job', { kind: SpanKind.CONSUMER, attributes: {
        'messaging.system': 'bullmq',
        ...(info?.queue ? { 'messaging.destination.name': info.queue } : {}),
        ...(info ? { 'job.attempt': info.attempt } : {}),
      } }, parent);
      pendingJobSpans.add(span);
      jobSpanContexts.set(key, span.spanContext());
      const end = (err?: unknown) => {
        if (err !== undefined) span.setStatus({ code: SpanStatusCode.ERROR, message: err instanceof Error ? err.message : 'job failed' });
        span.end();
      };
      let result: T;
      try { result = context.with(trace.setSpan(parent, span), run); } catch (e) { end(e); throw e; }
      const p = result as unknown as Promise<unknown> | undefined;
      if (p && typeof p.then === 'function') p.then(() => end(), (e: unknown) => end(e ?? new Error('job failed')));
      else end();
      return result;
    },
  };
}
