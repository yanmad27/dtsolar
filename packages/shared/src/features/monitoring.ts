import { definePermissions } from '../core/permissions';
import type { ConnectorVendor } from './sites';

/** Telemetry + site monitoring contract (docs/api-contract.md "Telemetry & monitoring"). Simulation and isolated vendor snapshots share the monitoring DTO. */
export const MonitoringPermission = definePermissions(
  { READ: 'monitoring:read', SIMULATE: 'monitoring:simulate' },
  { MANAGER: ['monitoring:read', 'monitoring:simulate'], TECHNICIAN: ['monitoring:read'], VIEWER: ['monitoring:read'] },
);

export const SIMULATION_PROFILES = ['normal', 'output_drop'] as const;
export type SimulationProfile = (typeof SIMULATION_PROFILES)[number];
export const SIMULATION_PROFILE_LABELS: Record<SimulationProfile, string> = { normal: 'Bình thường', output_drop: 'Giảm sản lượng (mô phỏng)' };

export const MONITORING_RANGES = ['day', 'month', 'year'] as const;
export type MonitoringRange = (typeof MONITORING_RANGES)[number];

/** Business-day timezone of every bucket (storage is UTC). */
export const MONITORING_TIMEZONE = 'UTC+7';

export interface MonitoringKpis {
  /** Latest inverter output (kW) as of "now"; null for past days / when there is no sample yet. */
  currentPowerKw: number | null;
  /** Highest summed inverter output in the period (kW). */
  peakPowerKw: number | null;
  /** Energy of the selected period (kWh): sum of INTERVAL energy of inverters only. */
  energyKwh: number | null;
  /** Change of `energyKwh` vs the previous equal-length period / same elapsed time (%); null when the base is 0. */
  energyChangePercent: number | null;
  /** Performance ratio (%) = E / (kWp × irradiation kWh/m²); null when irradiation or capacity is 0. */
  prPercent: number | null;
  prChangePoints: number | null;
  /** Mean temperature (°C) of the inverters at the reference time. */
  inverterTempC: number | null;
  inverterTempMaxC: number | null;
}

export interface MonitoringPoint {
  /** Bucket start, ISO-8601 UTC. */
  at: string;
  /** Local (UTC+7) label: `HH:mm` (day), `dd/MM` (month), `MM/yyyy` (year). */
  label: string;
  powerKw: number | null;
  energyKwh: number | null;
  irradianceWm2: number | null;
  /** Instantaneous PR (day view) or period PR (month/year); null when irradiation is 0. */
  prPercent: number | null;
}

export interface MonitoringWeather {
  condition: string;
  temperatureC: number;
  humidityPercent: number;
  windMs: number;
  irradianceWm2: number;
  cloudPercent: number;
  /** Compass label in Vietnamese ("B", "ĐB", "Đ", "ĐN", "N", "TN", "T", "TB"); simulated, deterministic per site and time. */
  windDirection: string | null;
  at: string;
  simulated: true;
}

export type MonitoringEventType = 'generation_start' | 'temperature_high' | 'device_offline' | 'stable';
export interface MonitoringEvent {
  at: string;
  type: MonitoringEventType;
  severity: 'info' | 'warning' | 'success';
  title: string;
  detail: string;
}

export interface MonitoringInverter {
  deviceId: string;
  code: string;
  serial: string;
  model: string | null;
  vendor: ConnectorVendor;
  status: 'online' | 'offline' | 'warning';
  voltageV: number | null;
  currentA: number | null;
  temperatureC: number | null;
  powerKw: number | null;
  /** Energy of the selected period from the per-inverter daily aggregates; null = no aggregate rows (unknown, not 0). */
  energyKwh: number | null;
}

export interface MonitoringSource { kind: 'vendor' | 'bridge'; lastSampleAt: string | null; stale: boolean }
export interface SiteMonitoringDto {
  source?: MonitoringSource;
  simulated: boolean;
  timezone: typeof MONITORING_TIMEZONE;
  range: MonitoringRange;
  /** Normalized key: `yyyy-MM-dd` (day), `yyyy-MM` (month), `yyyy` (year). */
  date: string;
  /** Today in UTC+7 (`yyyy-MM-dd`), the default date. */
  today: string;
  site: { id: string; name: string; slug: string; province: string | null; capacityKwp: number; connectorVendor: string | null; status: string };
  kpis: MonitoringKpis;
  points: MonitoringPoint[];
  weather: MonitoringWeather | null;
  events: MonitoringEvent[];
  inverters: MonitoringInverter[];
  /** False when the period has no stored telemetry (e.g. day older than 30 days, site without inverters). */
  hasData: boolean;
  /** True while a scenario change is still being regenerated (pending): values may be incomplete for a moment. */
  generating: boolean;
}

export interface SimulateTelemetryInput {
  profile?: SimulationProfile;
  /** Local date (UTC+7) of the latest drop day; the previous day is a drop day too. Default: today. Must be within the last 30 days. */
  anchorDate?: string;
}

export interface SimulateTelemetryResult {
  /** `completed`: regenerated synchronously (HTTP 200). `queued`: too large for the request, a worker job does it (HTTP 202). */
  status: 'completed' | 'queued';
  siteId: string;
  profile: SimulationProfile;
  anchorDate: string | null;
  dropPercent: number;
  from: string;
  to: string;
  samples: number;
  simulated: true;
}

/** Wind compass labels used by the simulator (Vietnamese: Bắc, Đông Bắc, Đông, Đông Nam, Nam, Tây Nam, Tây, Tây Bắc). */
export const WIND_DIRECTIONS = ['B', 'ĐB', 'Đ', 'ĐN', 'N', 'TN', 'T', 'TB'] as const;

/** F7 (#71): selected-day summary, site events list and site devices list (design 06). Figures are always kW / kWh / kWp. */
export const MONITORING_EVENT_SEVERITIES = ['ok', 'info', 'warning', 'critical'] as const;
export type MonitoringEventSeverity = (typeof MONITORING_EVENT_SEVERITIES)[number];
export const MONITORING_EVENT_SEVERITY_LABELS: Record<MonitoringEventSeverity, string> = { ok: 'Bình thường', info: 'Thông tin', warning: 'Cảnh báo', critical: 'Nghiêm trọng' };
export const SITE_EVENT_TYPES = ['generation_start', 'temperature_high', 'device_offline', 'device_reconnected', 'stable', 'other'] as const;
export type SiteEventType = (typeof SITE_EVENT_TYPES)[number];

export interface SiteEventDto {
  at: string;
  type: SiteEventType;
  severity: MonitoringEventSeverity;
  title: string;
  detail: string;
  /** true when served from the authored demo summary (R2) instead of derived from domain data. */
  authored: boolean;
}
export interface SiteEventsSummary { from: string; to: string; authored: boolean; simulated: boolean }

export const DEVICE_HEALTHS = ['healthy', 'minor_warning', 'offline'] as const;
export type DeviceHealth = (typeof DEVICE_HEALTHS)[number];
export const DEVICE_HEALTH_LABELS: Record<DeviceHealth, string> = { healthy: 'Khỏe mạnh', minor_warning: 'Cảnh báo nhẹ', offline: 'Mất kết nối' };

export interface SiteDeviceDto {
  id: string;
  /** `INV-01`. */
  code: string;
  /** `INV-01 (String 1)`. */
  label: string;
  serial: string;
  model: string | null;
  vendor: ConnectorVendor;
  health: DeviceHealth;
  /** Latest sample at or before the org's now; null when offline or no sample yet. */
  voltageV: number | null;
  currentA: number | null;
  temperatureC: number | null;
  powerKw: number | null;
  sampleAt: string | null;
}

export interface DaySummaryFigure {
  value: number | null;
  previous: number | null;
  delta: number | null;
  deltaPct: number | null;
  /** true when this figure comes from the authored demo summary (R2). */
  authored: boolean;
}
export interface DayCurvePoint { at: string | null; label: string; powerKw: number; prPercent: number | null }
export interface SiteDayWeatherDto {
  condition: string;
  temperatureC: number;
  humidityPercent: number;
  windMs: number;
  windDirection: string | null;
  irradianceWm2: number;
  cloudPercent: number | null;
  at: string;
  simulated: true;
  authored: boolean;
}
export interface SiteDaySummaryDto {
  source?: MonitoringSource;
  simulated: boolean;
  timezone: typeof MONITORING_TIMEZONE;
  /** Selected VN day `yyyy-MM-dd` and the previous VN day. */
  date: string;
  previousDate: string;
  today: string;
  /** `[from, to)` UTC instants of the selected VN day. */
  from: string;
  to: string;
  site: { id: string; name: string; slug: string; province: string | null; connectorVendor: string | null; status: string };
  capacityKwp: { value: number; authored: boolean };
  /** Power now (today only; null for other days), compared with the previous day at the same time of day. */
  power: DaySummaryFigure;
  /** Energy of the day so far (capped at org now), compared with the previous day over the same elapsed time. */
  energy: DaySummaryFigure & { deltaLabel: string };
  /** Performance ratio (%) and its change in percentage points. */
  pr: { percent: number | null; previousPercent: number | null; deltaPoints: number | null; authored: false };
  inverterTemp: { meanC: number | null; maxC: number | null; authored: false };
  curve: { authored: boolean; compareDate: string; totalKwh: number | null; deltaPct: number | null; points: DayCurvePoint[] };
  weather: SiteDayWeatherDto | null;
  hasData: boolean;
}

/** `POST /demo/scenario/reset`: result of reopening the seeded demo alert. `reset: false` = it was already open (nothing changed). */
export interface DemoScenarioResetResult {
  reset: boolean;
  alertId: string;
  fixtureKey: string;
  /** Status of the alert after the call (always `mo`). */
  alertStatus: 'mo';
}
