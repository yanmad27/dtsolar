import type { Context } from '@opentelemetry/api';
import type { Sampler, SamplingResult, Span, SpanProcessor } from '@opentelemetry/sdk-trace';
import { isUntracedSpan } from './filters';
import { redactQueriesInText, sanitizeAttributes, sanitizeSpanName } from './redact';

/** Drops root spans for static assets / health / socket.io (children follow their parent through ParentBasedSampler). */
export const untracedSampler: Sampler = {
  shouldSample(_ctx: Context, _traceId: string, name: string, _kind: number, attributes: Record<string, unknown>): SamplingResult {
    // sdk-trace 3.2.0 has no runtime SamplingDecision export: numeric values (0 NOT_RECORD, 2 RECORD_AND_SAMPLED).
    return { decision: (isUntracedSpan(name, attributes) ? 0 : 2) as SamplingResult['decision'] };
  },
  toString: () => 'UntracedSampler',
};

/**
 * Sanitizes EVERY span (ours and Next's own, success/error/abort) just before it is finalized and handed to the exporters.
 * `onEnding` runs while the span is still mutable and regardless of how the request ended. It must come before the batch processor.
 */
export class SanitizeSpans implements SpanProcessor {
  onStart(): void { /* nothing */ }
  onEnding(span: Span): void {
    try { const n = sanitizeSpanName(span.name); if (n !== span.name) span.updateName(n); } catch { /* never break the request path */ }
    try { sanitizeAttributes((span as unknown as { attributes?: Record<string, unknown> }).attributes); } catch { /* never break the request path */ }
    // Exceptions (message + stack) and the status message carry request URLs too (e.g. "ECONNREFUSED … /api/v1/x?token=…").
    try {
      const sp = span as unknown as { events?: { attributes?: Record<string, unknown> }[]; status?: { message?: string } };
      for (const ev of sp.events ?? []) sanitizeAttributes(ev.attributes);
      if (sp.status?.message) sp.status.message = redactQueriesInText(sp.status.message);
    } catch { /* never break the request path */ }
  }
  onEnd(): void { /* nothing */ }
  forceFlush(): Promise<void> { return Promise.resolve(); }
  shutdown(): Promise<void> { return Promise.resolve(); }
}
