import type { ConnectorVendor, DeviceStatus } from './sites';
export type IntegrationMode = 'native' | 'bridge';
export interface IntegrationBrand {
  vendor: ConnectorVendor; label: string; native: boolean; note: string;
  credentialFields: { key: string; label: string; secret: boolean; required: boolean }[];
  configFields: { key: string; label: string; required: boolean }[];
}
export interface IntegrationInput {
  siteId: string; vendor: ConnectorVendor; mode: IntegrationMode; externalPlantId: string;
  config: Record<string, string>; credentials: Record<string, string>;
}
export interface IntegrationDto {
  id: string; siteId: string; siteName: string; vendor: ConnectorVendor; mode: IntegrationMode;
  externalPlantId: string; config: Record<string, string>; hasCredentials: boolean; enabled: boolean;
  status: 'pending' | 'connected' | 'error' | 'paused'; statusMessage: string | null;
  lastAttemptAt: string | null; lastSuccessAt: string | null; lastSampleAt: string | null; stale: boolean;
  /** True for the single real connection of a demo org with the allowance: edit/credentials/enable endpoints answer 409 (sync stays open). */
  locked: boolean;
}
/** Daily counters belong to recordedAt's UTC+7 date. Null means unknown. */
export interface VendorReadingInput {
  serial: string; model?: string; recordedAt: string; status: DeviceStatus;
  powerKw?: number | null; energyTodayKwh?: number | null; energyTotalKwh?: number | null;
  voltageV?: number | null; currentA?: number | null; temperatureC?: number | null;
  batterySocPercent?: number | null; batteryPowerKw?: number | null; gridPowerKw?: number | null; loadPowerKw?: number | null;
}
export interface IntegrationSyncResult { accepted: number; lastSampleAt: string | null }
