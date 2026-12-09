import type { RootCauseInput, RootCauseResult } from '@dt/shared';

export const ROOT_CAUSE_ANALYZER = Symbol('ROOT_CAUSE_ANALYZER');

/**
 * AI stays behind this interface (deterministic rules now; a Python/LLM service later). Contract: every number in the
 * result (evidence, explanation, recommendations) comes from `input.measurements`; no I/O, no wall-clock, same input =
 * same output. The caller persists the result (alert_analyses) as a new version.
 */
export interface RootCauseAnalyzer {
  analyze(input: RootCauseInput): Promise<RootCauseResult>;
}
