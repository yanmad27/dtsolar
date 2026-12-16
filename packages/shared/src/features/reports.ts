import { definePermissions } from '../core/permissions';

/** Impact metrics (`/reports`). OWNER gets everything; read-only evidence for MANAGER and VIEWER. */
export const ReportsPermission = definePermissions(
  { REPORTS_READ: 'reports:read' },
  { MANAGER: ['reports:read'], VIEWER: ['reports:read'] },
);

/** `measured` = counted from tenant data; `estimated` = derived by a documented formula (UI: "mô phỏng"); `mock` = placeholder awaiting real numbers (UI: "mô phỏng"). */
export type ImpactSource = 'measured' | 'estimated' | 'mock';
export type ImpactUnit = 'site' | 'platform' | 'incident' | 'ticket' | 'hour' | 'vnd' | 'percent' | 'business';

/** Reporting window: `from` inclusive, `to` exclusive, both ISO instants at VN midnight. */
export interface ImpactPeriod { from: string; to: string; days: number }

export interface ImpactMetric {
  /** null = no data to compute from (e.g. MTTR without completed tickets); never a fabricated number. */
  value: number | null;
  unit: ImpactUnit;
  source: ImpactSource;
  /** Window the value covers. `sitesManaged`/`platformsReplaced` are snapshots at `period.to`. */
  period: ImpactPeriod;
  /** Human-readable formula for estimated values (constants included); null for measured ones. */
  formula: string | null;
}

/** One editable pain-point / survey row (table `impact_survey_items`). `source` is `mock` until real numbers replace it. */
export interface ImpactSurveyItem {
  key: string;
  label: string;
  value: number;
  unit: ImpactUnit;
  source: ImpactSource;
  sampleSize: number | null;
}

export interface ImpactMetrics {
  period: ImpactPeriod;
  /** Non-simulated (real/vendor) sites only. */
  sitesManaged: ImpactMetric;
  /** Simulated sites, reported apart with source `mock` (UI: "mô phỏng"). */
  simulatedSites: ImpactMetric;
  incidentsDetected: ImpactMetric;
  ticketsCompleted: ImpactMetric;
  /** Mean hours from ticket creation to completion, over tickets completed in the period. */
  meanTimeToResolveHours: ImpactMetric;
  platformsReplaced: ImpactMetric;
  staffHoursSaved: ImpactMetric;
  costSavedVnd: ImpactMetric;
  /** Businesses surveyed + pain-point rates; empty for an org with no survey rows. */
  survey: ImpactSurveyItem[];
}
