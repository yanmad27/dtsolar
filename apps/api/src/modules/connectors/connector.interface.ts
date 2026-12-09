import type { ConnectorConfig, ConnectorInfo, ConnectorTestResult, ConnectorVendor } from '@dt/shared';

/** One telemetry sample of a device. Declared for D4; the D3 mocks do not implement `fetchTelemetry`. */
export interface TelemetrySample {
  deviceSerial: string;
  recordedAt: string;
  powerKw: number;
  energyKwh: number;
}

/** Vendor integration behind a common interface (never Huawei-only). Implementations are pure/deterministic in D3a. */
export interface InverterConnector {
  readonly vendor: ConnectorVendor;
  describe(): ConnectorInfo;
  testConnection(config: ConnectorConfig): Promise<ConnectorTestResult>;
  /** D4: pull telemetry for a time range. Optional until the telemetry issue lands. */
  fetchTelemetry?(config: ConnectorConfig, from: Date, to: Date): Promise<TelemetrySample[]>;
}
