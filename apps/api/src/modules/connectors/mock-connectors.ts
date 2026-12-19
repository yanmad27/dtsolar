import type { ConnectorConfig, ConnectorInfo, ConnectorTestResult, ConnectorVendor } from '@dt/shared';
import type { InverterConnector } from './connector.interface';

/** Stable small number from a string (deterministic mock latency). */
const hash = (s: string): number => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

/**
 * Mocked vendor connector: no network. `testConnection` succeeds when the required settings are present and the
 * station id does not start with `FAIL`; latency is derived from the station id so results are reproducible.
 */
class MockConnector implements InverterConnector {
  constructor(
    readonly vendor: ConnectorVendor,
    private readonly label: string,
    private readonly optionLabel: string,
    private readonly infoText: string,
    private readonly fields: ConnectorInfo['configFields'],
  ) {}

  describe(): ConnectorInfo {
    return { vendor: this.vendor, label: this.label, optionLabel: this.optionLabel, infoText: this.infoText, configFields: this.fields, capabilities: { testConnection: true, fetchTelemetry: false } };
  }

  async testConnection(config: ConnectorConfig): Promise<ConnectorTestResult> {
    const base = { vendor: this.vendor, simulated: true as const };
    const missing = this.fields.filter((f) => f.required && (config[f.key] === undefined || String(config[f.key]).trim() === ''));
    if (missing.length) return { ...base, ok: false, latencyMs: 0, message: `Thiếu cấu hình: ${missing.map((f) => f.label).join(', ')}` };
    const station = String(config[this.fields[0].key] ?? '');
    if (station.toUpperCase().startsWith('FAIL')) return { ...base, ok: false, latencyMs: 3000, message: `Không kết nối được ${this.label} (mô phỏng)` };
    return { ...base, ok: true, latencyMs: 80 + (hash(`${this.vendor}:${station}`) % 120), message: `Kết nối ${this.label} thành công (mô phỏng)` };
  }
}

export const MOCK_CONNECTORS: InverterConnector[] = [
  ...(['solis', 'solax', 'luxpower', 'goodwe'] as const).map((vendor) => new MockConnector(vendor, vendor, vendor,
    'Cấu hình mô phỏng; vào trang công trình → Kết nối inverter để dùng dữ liệu thật.', [{ key: 'plantId', label: 'Mã trạm', required: true }])),
  new MockConnector('huawei_fusionsolar', 'Huawei FusionSolar', 'Huawei (FusionSolar)',
    'Kết nối trực tiếp với nền tảng FusionSolar của Huawei để tự động thu thập dữ liệu sản lượng, hiệu suất và trạng thái thiết bị.', [
    { key: 'stationCode', label: 'Mã trạm', required: true }, { key: 'region', label: 'Khu vực máy chủ', required: false },
  ]),
  new MockConnector('growatt', 'Growatt', 'Growatt (ShinePhone)',
    'Kết nối với nền tảng Growatt để tự động thu thập dữ liệu sản lượng và trạng thái thiết bị.', [
    { key: 'plantId', label: 'Mã nhà máy', required: true }, { key: 'server', label: 'Máy chủ', required: false },
  ]),
  new MockConnector('deye', 'Deye', 'Deye (Deye Cloud)',
    'Kết nối với Deye Cloud để tự động thu thập dữ liệu sản lượng và trạng thái inverter.', [
    { key: 'stationId', label: 'Mã trạm', required: true }, { key: 'server', label: 'Máy chủ', required: false },
  ]),
  new MockConnector('sungrow', 'Sungrow iSolarCloud', 'Sungrow (iSolarCloud)',
    'Kết nối với nền tảng iSolarCloud của Sungrow để tự động thu thập dữ liệu sản lượng, hiệu suất và trạng thái thiết bị.', [
    { key: 'psId', label: 'Mã hệ thống', required: true }, { key: 'region', label: 'Khu vực máy chủ', required: false },
  ]),
];
