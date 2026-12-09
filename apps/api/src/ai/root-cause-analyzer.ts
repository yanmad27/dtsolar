import type { Alert, Plant, RootCauseAnalysis } from '@dt/shared';

export const ROOT_CAUSE_ANALYZER = Symbol('ROOT_CAUSE_ANALYZER');

export interface AnalysisContext { plant?: Plant }

/** AI stays behind this interface (stub now; Python service later). */
export interface RootCauseAnalyzer {
  analyze(alert: Alert, context: AnalysisContext): Promise<RootCauseAnalysis>;
}
