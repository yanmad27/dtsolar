import { definePermissions } from '../core/permissions';

/** Telemetry + site monitoring contract (docs/api-contract.md "Telemetry & monitoring"). All data is simulated ("mô phỏng"). */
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
  energyKwh: number;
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
  energyKwh: number;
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
  status: 'online' | 'offline' | 'warning';
  voltageV: number | null;
  currentA: number | null;
  temperatureC: number | null;
  powerKw: number | null;
  /** Energy of the selected period from the per-inverter daily aggregates; null = no aggregate rows (unknown, not 0). */
  energyKwh: number | null;
}

export interface SiteMonitoringDto {
  simulated: true;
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
