import { ALERT_TIMEZONE, severityForDrop, type AlertAnalysisDto, type AlertDto, type AnalysisWindow, type DataCoverage, type Severity } from '@dt/shared';
import type { AlertAnalysis } from '../../database/entities/alert-analysis.entity';
import type { Alert } from '../../database/entities/alert.entity';
import { addDays, localDayStart } from '../telemetry/time';

/** `INV-02` from the serial (same rule as monitoring), else the serial itself. */
export const deviceCodeOf = (serial: string): string => /INV-\d+$/i.exec(serial)?.[0].toUpperCase() ?? serial;

export const windowOf = (date: string, end: Date): AnalysisWindow => ({ date, start: localDayStart(date).toISOString(), end: end.toISOString(), timezone: ALERT_TIMEZONE });
/** End of local day `date` (exclusive). */
export const dayEnd = (date: string): Date => localDayStart(addDays(date, 1));

export const round = (n: number, d: number): number => { const f = 10 ** d; return Math.round(n * f) / f; };

export const coverageOf = (a: Pick<Alert, 'expectedSlots' | 'currentSlots' | 'baselineDays'>): DataCoverage => ({
  expectedSlots: a.expectedSlots, currentSlots: a.currentSlots, baselineDays: a.baselineDays,
  currentPct: a.expectedSlots > 0 ? round((a.currentSlots / a.expectedSlots) * 100, 1) : 0,
});

export interface AlertExtras { /** Follows the site data source: false only for `telemetrySource === 'vendor'`. */ simulated: boolean; siteName: string | null; siteSlug: string | null; deviceCode: string | null; latestAnalysisId: string | null; latestAnalysisVersion: number | null }

export function toAlertDto(a: Alert, x: AlertExtras): AlertDto {
  const drop = Number(a.dropPct);
  return {
    id: a.id, siteId: a.siteId, siteName: x.siteName, siteSlug: x.siteSlug, deviceId: a.deviceId, deviceCode: x.deviceCode,
    type: a.type, severity: a.severity, status: a.status, title: a.title, description: a.description,
    detectedAt: a.detectedAt.toISOString(), lastDetectedAt: a.lastDetectedAt.toISOString(),
    window: windowOf(String(a.windowDate).slice(0, 10), a.windowEnd),
    detail: a.detail ?? (a.type === 'output_drop' ? { type: 'output_drop', dropPercent: drop, baselineDays: a.baselineDays } : null),
    dropPercent: drop, changePercent: -drop, baselineValue: Number(a.baselineValue), currentValue: Number(a.currentValue), unit: a.unit,
    thresholdPercent: Number(a.thresholdPct), coverage: coverageOf(a), fixtureKey: a.fixtureKey,
    seenAt: a.seenAt ? a.seenAt.toISOString() : null, latestAnalysisId: x.latestAnalysisId, latestAnalysisVersion: x.latestAnalysisVersion,
    simulated: x.simulated, createdAt: a.createdAt.toISOString(), updatedAt: a.updatedAt.toISOString(),
  };
}

export function toAnalysisDto(a: AlertAnalysis): AlertAnalysisDto {
  const confidence = Number(a.confidence);
  return {
    id: a.id, alertId: a.alertId, version: a.version, causeCode: a.causeCode, cause: a.cause, confidence,
    evidence: a.evidence, explanation: a.explanation, evidenceSummary: a.evidenceSummary ?? a.explanation, recommendations: a.recommendations, analyzerVersion: a.analyzerVersion,
    confidencePct: Math.round(confidence * 100), recommendedActions: a.recommendations.map((r) => r.text), generatedBy: a.analyzerVersion,
    window: a.window, coverage: a.coverage, createdAt: a.createdAt.toISOString(), simulated: true,
  };
}

/** Threshold and severity are decided on the RAW change (14.996 % is not 15 %); rounding is for storage and display only. */
export function classifyDrop(changePercent: number, thresholdPercent: number): { breach: boolean; severity: Severity; dropPct: number } {
  const raw = -changePercent;
  return { breach: raw >= thresholdPercent, severity: severityForDrop(raw), dropPct: round(raw, 2) };
}

/** JSON with recursively sorted object keys: equal values always serialise equally (used for input hashes). */
export function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${stableStringify(x)}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}
