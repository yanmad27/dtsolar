import { definePermissions } from '../core/permissions';
import type { ListResponse } from '../core/pagination';
import type { CustomerStatus, CustomerType } from './customers';
import type { SimulationProfile } from './monitoring';

/** Sites, devices and connectors contract (docs/api-contract.md). IDs are decimal strings. */
export const SitePermission = definePermissions(
  { READ: 'sites:read', WRITE: 'sites:write' },
  { MANAGER: ['sites:read', 'sites:write'], TECHNICIAN: ['sites:read'], VIEWER: ['sites:read'] },
);
export const DevicePermission = definePermissions(
  { READ: 'devices:read', WRITE: 'devices:write' },
  { MANAGER: ['devices:read', 'devices:write'], TECHNICIAN: ['devices:read'], VIEWER: ['devices:read'] },
);

/** Changing a site's lifecycle stage (writes the stage history). MANAGER + OWNER; read follows `sites:read`. */
export const SiteStagePermission = definePermissions({ WRITE: 'sites:stage_write' }, { MANAGER: ['sites:stage_write'] });

export const SITE_LIFECYCLE_STAGES = ['tu_van', 'khao_sat', 'bao_gia', 'lap_dat', 'van_hanh', 'bao_tri'] as const;
export type SiteLifecycleStage = (typeof SITE_LIFECYCLE_STAGES)[number];
export const SITE_LIFECYCLE_LABELS: Record<SiteLifecycleStage, string> = {
  tu_van: 'Tư vấn', khao_sat: 'Khảo sát', bao_gia: 'Báo giá', lap_dat: 'Lắp đặt', van_hanh: 'Vận hành', bao_tri: 'Bảo trì',
};

/** `ban_nhap` = "Lưu nháp" (design 01): relaxed validation, excluded from summaries until published. */
export const SITE_STATUSES = ['dang_hoat_dong', 'giam_hieu_suat', 'su_co', 'ngung_hoat_dong', 'ban_nhap'] as const;
export type SiteStatus = (typeof SITE_STATUSES)[number];
export const SITE_STATUS_LABELS: Record<SiteStatus, string> = {
  dang_hoat_dong: 'Đang hoạt động', giam_hieu_suat: 'Giảm hiệu suất', su_co: 'Sự cố', ngung_hoat_dong: 'Ngừng hoạt động', ban_nhap: 'Bản nháp',
};

export const SITE_SYSTEM_TYPES = ['ap_mai', 'mat_dat', 'noi_mat_nuoc', 'luu_tru_hybrid'] as const;
export type SiteSystemType = (typeof SITE_SYSTEM_TYPES)[number];
export const SITE_SYSTEM_TYPE_LABELS: Record<SiteSystemType, string> = {
  ap_mai: 'Điện mặt trời áp mái', mat_dat: 'Điện mặt trời mặt đất', noi_mat_nuoc: 'Điện mặt trời nổi', luu_tru_hybrid: 'Hệ lưu trữ / hybrid',
};

/** Stored per-site connection state (domain-backed, not derived from devices). */
export const SITE_CONNECTION_STATUSES = ['da_ket_noi', 'chua_ket_noi', 'mat_ket_noi'] as const;
export type SiteConnectionStatus = (typeof SITE_CONNECTION_STATUSES)[number];
export const SITE_CONNECTION_STATUS_LABELS: Record<SiteConnectionStatus, string> = {
  da_ket_noi: 'Đã kết nối', chua_ket_noi: 'Chưa kết nối', mat_ket_noi: 'Mất kết nối',
};

export const SITE_NOTES_MAX = 500;

export const CONNECTOR_VENDORS = ['huawei_fusionsolar', 'growatt', 'deye', 'sungrow', 'solis', 'solax', 'luxpower', 'goodwe'] as const;
export type ConnectorVendor = (typeof CONNECTOR_VENDORS)[number];
export const CONNECTOR_VENDOR_LABELS: Record<ConnectorVendor, string> = {
  huawei_fusionsolar: 'Huawei FusionSolar', growatt: 'Growatt', deye: 'Deye', sungrow: 'Sungrow iSolarCloud',
  solis: 'SolisCloud', solax: 'SolaX Cloud', luxpower: 'LuxPower', goodwe: 'GoodWe SEMS',
};

export const DEVICE_TYPES = ['inverter', 'meter', 'datalogger'] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];
export const DEVICE_TYPE_LABELS: Record<DeviceType, string> = { inverter: 'Inverter', meter: 'Đồng hồ đo', datalogger: 'Bộ ghi dữ liệu' };

export const DEVICE_STATUSES = ['online', 'offline', 'warning'] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];
export const DEVICE_STATUS_LABELS: Record<DeviceStatus, string> = { online: 'Trực tuyến', offline: 'Mất kết nối', warning: 'Cảnh báo' };

/** Non-secret connector settings: flat map of scalars; keys matching /pass|secret|token|key/i are rejected with 400. */
export type ConnectorConfig = Record<string, string | number | boolean>;

export interface DeviceDto {
  id: string;
  siteId: string;
  type: DeviceType;
  vendor: ConnectorVendor;
  model: string | null;
  serial: string;
  ratedKw: number | null;
  status: DeviceStatus;
  createdAt: string;
  updatedAt: string;
}

export interface DeviceInput {
  type: DeviceType;
  vendor: ConnectorVendor;
  model?: string | null;
  serial: string;
  ratedKw?: number | null;
  status?: DeviceStatus;
}

export interface SiteDto {
  telemetrySource?: 'simulated' | 'vendor';
  id: string;
  customerId: string;
  customerName: string | null;
  name: string;
  slug: string;
  code: string | null;
  address: string | null;
  province: string | null;
  latitude: number | null;
  longitude: number | null;
  capacityKwp: number;
  commissioningDate: string | null;
  lifecycleStage: SiteLifecycleStage;
  status: SiteStatus;
  connectorVendor: ConnectorVendor | null;
  /** Distinct vendors of the site's devices (sorted); falls back to `[connectorVendor]` when it has no devices. */
  vendors: ConnectorVendor[];
  connectorConfig: ConnectorConfig | null;
  systemType: SiteSystemType | null;
  inverterCount: number | null;
  connectionStatus: SiteConnectionStatus;
  notes: string | null;
  isDraft: boolean;
  deviceCount: number;
  createdAt: string;
  updatedAt: string;
}

export const STAGE_HISTORY_SOURCES = ['manual', 'demo'] as const;
export type StageHistorySource = (typeof STAGE_HISTORY_SOURCES)[number];
export const SITE_STAGE_NOTE_MAX = 500;

/** One stage change of a site. `fromStage` is null for the first recorded stage. */
export interface SiteStageHistoryDto {
  id: string;
  siteId: string;
  fromStage: SiteLifecycleStage | null;
  toStage: SiteLifecycleStage;
  enteredAt: string;
  note: string | null;
  source: StageHistorySource;
  actor: { id: string; fullName: string } | null;
  createdAt: string;
}

export interface SiteStageTransitionInput { toStage: SiteLifecycleStage; enteredAt?: string; note?: string | null }

/** When a stage was entered. `estimated: true` = not recorded, a fallback guess (current stage only, from `site.createdAt`). Unknown stages are null. */
export interface StageDateDto { enteredAt: string; estimated: boolean }
export type SiteStageDates = Record<SiteLifecycleStage, StageDateDto | null>;

export interface SiteDetailDto extends SiteDto {
  /** Real per-stage dates from the stage history (additive); unknown stages stay null. */
  stageDates?: SiteStageDates;
  customer: { id: string; code: string; name: string; type: CustomerType; status: CustomerStatus; province: string | null };
  devices: DeviceDto[];
}

/**
 * Create body. Plain create (`status` != `ban_nhap`) requires customerId, name, capacityKwp (legacy contract; the new fields are optional).
 * A draft (`status: 'ban_nhap'`) requires only customerId and name; `POST /sites/:id/publish` then validates `SITE_PUBLISH_REQUIRED`.
 */
export interface SiteInput {
  customerId: string;
  name: string;
  slug?: string;
  code?: string | null;
  address?: string | null;
  province?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  capacityKwp: number;
  commissioningDate?: string | null;
  lifecycleStage?: SiteLifecycleStage;
  status?: SiteStatus;
  connectorVendor?: ConnectorVendor | null;
  connectorConfig?: ConnectorConfig | null;
  systemType?: SiteSystemType | null;
  inverterCount?: number | null;
  connectionStatus?: SiteConnectionStatus;
  /** Max 500 characters. */
  notes?: string | null;
  /** Telemetry simulation scenario; default `output_drop` so a new org's demo reaches an alert (docs/api-contract.md). */
  simulationProfile?: SimulationProfile;
  devices?: DeviceInput[];
}

/** Body of "Lưu nháp": only customerId + name are required, every other field is optional (status is forced to `ban_nhap`). */
export type SiteDraftInput = Partial<Omit<SiteInput, 'status'>> & Pick<SiteInput, 'customerId' | 'name'>;

export interface SiteSummary {
  total: number;
  capacityMwp: number;
  deviceCount: number;
  byStatus: Record<SiteStatus, number>;
}

export type SiteListResponse = ListResponse<SiteDto, SiteSummary> & { summary: SiteSummary };

/** Fields a draft must have filled before `POST /sites/:id/publish` succeeds (capacityKwp must be > 0). */
export const SITE_PUBLISH_REQUIRED = ['address', 'systemType', 'capacityKwp', 'inverterCount', 'connectorVendor', 'commissioningDate'] as const;

export interface ConnectorInfo {
  vendor: ConnectorVendor;
  label: string;
  /** Adapter option text for the form, e.g. "Huawei (FusionSolar)". */
  optionLabel: string;
  /** Vietnamese explanation shown under the adapter select. */
  infoText: string;
  /** Non-secret settings the connector understands (key → Vietnamese label). */
  configFields: { key: string; label: string; required: boolean }[];
  /** `fetchTelemetry` is declared for D4 and not implemented by the mocks. */
  capabilities: { testConnection: true; fetchTelemetry: boolean };
}

export interface ConnectorTestResult {
  vendor: ConnectorVendor;
  ok: boolean;
  latencyMs: number;
  message: string;
  simulated: true;
}
