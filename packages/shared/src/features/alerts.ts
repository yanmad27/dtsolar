import { definePermissions } from '../core/permissions';
import type { ListResponse } from '../core/pagination';
import type { Severity } from './domain';

/**
 * Alerts + root-cause analysis contract (docs/api-contract.md "Alerts & analysis"). IDs are decimal strings.
 * `alerts:read` / `alerts:analyze` already exist (base-permissions); `alerts:write` (detect, mark seen) is new.
 */
export const AlertPermission = definePermissions(
  { READ: 'alerts:read', WRITE: 'alerts:write', ANALYZE: 'alerts:analyze' },
  { MANAGER: ['alerts:read', 'alerts:write', 'alerts:analyze'], TECHNICIAN: ['alerts:read'], VIEWER: ['alerts:read'] },
);

export const ALERT_TYPES = ['output_drop', 'inverter_offline', 'high_temperature', 'scheduled_maintenance'] as const;
export type AlertType = (typeof ALERT_TYPES)[number];
export const ALERT_TYPE_LABELS: Record<AlertType, string> = {
  output_drop: 'Sản lượng giảm',
  inverter_offline: 'Mất kết nối inverter',
  high_temperature: 'Nhiệt độ cao',
  scheduled_maintenance: 'Bảo trì định kỳ',
};

/** Structured per-type detail (`alerts.detail`); the web turns it into text with `formatAlertDetail`. */
export type AlertDetail =
  | { type: 'output_drop'; dropPercent: number; baselineDays?: number }
  | { type: 'inverter_offline'; deviceCode: string; durationMinutes: number; /** true = longer than 15 minutes ("> 15 phút") */ exceeds?: boolean }
  | { type: 'high_temperature'; deviceCode?: string; temperatureC: number; thresholdC: number }
  | { type: 'scheduled_maintenance'; dueInDays: number };

/** Offline durations above this are shown as "> 15 phút" when `exceeds` is set. */
export const OFFLINE_EXCEEDS_MINUTES = 15;

/** vi-VN number without Intl (identical on every runtime): `1.234,5`, rounded to `digits` decimals, `-` for negatives. */
function viNumber(n: number, digits: number): string {
  const [int, frac] = Math.abs(n).toFixed(digits).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${n < 0 && Number(n.toFixed(digits)) !== 0 ? '-' : ''}${grouped}${frac ? `,${frac}` : ''}`;
}

/** The bracketed text of screen 02's "type (detail)" cell, without the brackets: `−18,7% so với TB 7 ngày`, `INV-03, > 15 phút`, `78°C, vượt ngưỡng`, `còn 3 ngày`. */
export function formatAlertDetail(d: AlertDetail): string {
  switch (d.type) {
    case 'output_drop': return `−${viNumber(Math.abs(d.dropPercent), 1)}% so với TB ${d.baselineDays ?? 7} ngày`;
    case 'inverter_offline': return `${d.deviceCode}, ${d.exceeds ? `> ${OFFLINE_EXCEEDS_MINUTES}` : viNumber(d.durationMinutes, 0)} phút`;
    case 'high_temperature': return `${viNumber(d.temperatureC, 0)}°C, ${d.temperatureC >= d.thresholdC ? 'vượt ngưỡng' : 'tiệm cận ngưỡng'}`;
    case 'scheduled_maintenance': return `còn ${viNumber(d.dueInDays, 0)} ngày`;
  }
}

/** Full cell text: `Sản lượng giảm (−18,7% so với TB 7 ngày)`; the bare label when there is no detail. */
export function formatAlertTypeWithDetail(type: AlertType, detail: AlertDetail | null): string {
  return detail ? `${ALERT_TYPE_LABELS[type]} (${formatAlertDetail(detail)})` : ALERT_TYPE_LABELS[type];
}

export const ALERT_STATUSES = ['mo', 'da_xu_ly'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];
export const ALERT_STATUS_LABELS: Record<AlertStatus, string> = { mo: 'Đang mở', da_xu_ly: 'Đã xử lý' };

export const ALERT_SEVERITIES = ['cao', 'trung_binh', 'thap'] as const satisfies readonly Severity[];
export const ALERT_SEVERITY_LABELS: Record<Severity, string> = { cao: 'Cao', trung_binh: 'Trung bình', thap: 'Thấp' };

/** Detection rule: raise when the inverter's energy is at least this many % below its trailing 7-day mean (same slots). */
export const DEFAULT_DROP_THRESHOLD_PERCENT = 15;
/** Severity by drop size: >= 25 % cao, >= 15 % trung_binh, below that thap (only reachable with a lowered threshold). */
export const SEVERITY_CAO_DROP_PERCENT = 25;
export const SEVERITY_TRUNG_BINH_DROP_PERCENT = 15;
export const severityForDrop = (dropPercent: number): Severity =>
  dropPercent >= SEVERITY_CAO_DROP_PERCENT ? 'cao' : dropPercent >= SEVERITY_TRUNG_BINH_DROP_PERCENT ? 'trung_binh' : 'thap';

export const ALERT_TIMEZONE = 'UTC+7';

/** Compared window: local day `date` from its first slot to `end` (UTC instants, ISO-8601). */
export interface AnalysisWindow {
  date: string;
  start: string;
  end: string;
  timezone: typeof ALERT_TIMEZONE;
}

/** Share of expected samples that were present (the comparison only uses slots present in current AND baseline days). */
export interface DataCoverage {
  expectedSlots: number;
  currentSlots: number;
  /** currentSlots / expectedSlots x 100, 1 decimal. */
  currentPct: number;
  /** Baseline days (of 7) that were covered. */
  baselineDays: number;
}

export const EVIDENCE_KEYS = ['inverter_energy', 'peer_energy', 'irradiation', 'inverter_temperature'] as const;
export type EvidenceKey = (typeof EVIDENCE_KEYS)[number];
export const EVIDENCE_LABELS: Record<EvidenceKey, string> = {
  inverter_energy: 'Sản lượng inverter',
  peer_energy: 'Sản lượng các inverter còn lại',
  irradiation: 'Bức xạ mặt trời tại công trình',
  inverter_temperature: 'Nhiệt độ inverter',
};

/** One measured quantity: `baseline` = trailing mean over the covered days (same slots), `current` = the alert's day. */
export interface MeasurementInput {
  key: EvidenceKey;
  baseline: number;
  current: number;
  unit: string;
  /** Share of the window's slots present for this series, 0-100. */
  coveragePct: number;
  /** Number of series averaged (peer inverters), when relevant. */
  samples?: number;
}

export interface RootCauseInput {
  alertId: string;
  alertType: AlertType;
  site: { name: string; slug: string };
  /** null for a site-level alert (no device). */
  device: { code: string; model: string | null } | null;
  window: AnalysisWindow;
  coverage: DataCoverage;
  /** `inverter_energy` is always present; the rest only when stored data exists for them. */
  measurements: MeasurementInput[];
}

export interface EvidenceItem {
  key: EvidenceKey;
  /** Vietnamese label of the metric. */
  metric: string;
  baseline: number;
  current: number;
  unit: string;
  /** (current - baseline) / baseline x 100; null when baseline is 0. */
  changePercent: number | null;
  window: AnalysisWindow;
  coveragePct: number;
  samples?: number;
}

export interface Recommendation { step: number; text: string }

export const CAUSE_CODES = ['thermal_derating', 'low_irradiation', 'site_wide_loss', 'inverter_string_loss', 'soiling', 'undetermined'] as const;
export type CauseCode = (typeof CAUSE_CODES)[number];

/** Vietnamese labels of the cause codes that are fixed texts (the rule analyzer's own causes are longer sentences). */
export const SOILING_CAUSE_LABEL = 'Bám bẩn tấm pin';

export interface RootCauseResult {
  causeCode: CauseCode;
  cause: string;
  /** Narrative paragraph (Vietnamese) summarising the evidence; the 02 screen's "Xem bằng chứng" text. */
  evidenceSummary: string;
  /** 0-1 */
  confidence: number;
  evidence: EvidenceItem[];
  explanation: string;
  /** >= 3, numbered from 1. */
  recommendations: Recommendation[];
  analyzerVersion: string;
}

/** A persisted analysis version. The ticket (D6) references `id`. `confidencePct` / `recommendedActions` / `generatedBy` keep the legacy dashboard shape. */
export interface AlertAnalysisDto extends RootCauseResult {
  id: string;
  alertId: string;
  /** 1, 2, ... per alert; a new run never overwrites an older one. */
  version: number;
  confidencePct: number;
  recommendedActions: string[];
  generatedBy: string;
  window: AnalysisWindow;
  coverage: DataCoverage;
  createdAt: string;
  simulated: true;
}

export interface AlertDto {
  id: string;
  siteId: string;
  siteName: string | null;
  siteSlug: string | null;
  /** null for a site-level alert. */
  deviceId: string | null;
  deviceCode: string | null;
  type: AlertType;
  severity: Severity;
  status: AlertStatus;
  title: string;
  description: string;
  /** First detection (ISO-8601 UTC). */
  detectedAt: string;
  lastDetectedAt: string;
  window: AnalysisWindow;
  /** Per-type structured detail; null for rows written before F1 whose type is not `output_drop`. `output_drop` rows always get one (derived from `dropPercent`). */
  detail: AlertDetail | null;
  /** Positive number: how far below the baseline (e.g. 18.7). */
  dropPercent: number;
  /** Negative: (current - baseline) / baseline x 100. */
  changePercent: number;
  baselineValue: number;
  currentValue: number;
  unit: string;
  thresholdPercent: number;
  coverage: DataCoverage;
  fixtureKey: string | null;
  seenAt: string | null;
  latestAnalysisId: string | null;
  latestAnalysisVersion: number | null;
  /** `false` for alerts of a real vendor site (`telemetrySource === 'vendor'`), `true` for simulator sites. */
  simulated: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AlertSummary { total: number; open: number; bySeverity: Record<Severity, number> }
export type AlertListResponse = ListResponse<AlertDto, AlertSummary> & {
  summary: AlertSummary;
  /** Time (ISO-8601 UTC) of the organization's last detection run; null before the first one. Server-owned, never client time. */
  lastDetectionAt: string | null;
};

export interface DetectSkip {
  deviceId: string;
  deviceCode: string;
  date: string;
  /** `regenerating` and `state_changed` = the generation state was pending / moved while comparing; others come from the comparison. */
  reason: 'no_expected_slots' | 'current_incomplete' | 'baseline_incomplete' | 'regenerating' | 'state_changed';
}

export interface DetectResult {
  siteId: string;
  evaluatedAt: string;
  thresholdPercent: number;
  created: AlertDto[];
  updated: AlertDto[];
  unchanged: AlertDto[];
  skipped: DetectSkip[];
  /** True when the site was evaluated less than 30 s ago: nothing was recomputed or written, `unchanged` lists the open alerts. */
  cooldown?: boolean;
  simulated: true;
}

export interface UpdateAlertInput { seen: boolean }
