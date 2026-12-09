import { resolveDateText } from '@/core';

/** Parses vi-VN ("1.000,5") or plain ("1000.5") decimals; NaN when not a number. */
export function parseDecimal(text: string): number {
  const t = text.trim();
  if (!t) return NaN;
  const n = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t;
  return /^-?\d+(\.\d+)?$/.test(n) ? Number(n) : NaN;
}

/** Vietnamese error for the visible commissioning-date text (DatePicker emits '' for invalid/partial text), or undefined when empty/valid. */
export const commissioningDateError = (text: string): string | undefined => resolveDateText(text).error;

/** Version token: a response is applied only when its token is still current (any vendor/config change calls `invalidate`). */
export function createTokenGate() {
  let current = 0;
  return {
    begin: () => ++current,
    invalidate: () => { current += 1; },
    isCurrent: (token: number) => token === current,
  };
}

export const DEFAULTS = {
  name: 'NM ĐMT Long An 2',
  customerName: 'Công ty CP Năng Lượng Long An',
  address: 'Xã Tân Lập, Huyện Thủ Thừa, Tỉnh Long An',
  capacity: '1.000,00',
  inverterCount: '10',
  notes: 'Công trình giai đoạn 1, sử dụng inverter Huawei SUN2000-100KTL-M1.',
  lat: '10.6196',
  lng: '106.3871',
} as const;

export interface ChecklistInput {
  customerId: string;
  address: string;
  capacity: string;
  /** Inverter detail rows (model + serial). */
  devices: { model: string; serial: string }[];
  connectionTested: boolean;
  docsReady: boolean;
}

/** The 6 "Thông tin cần chuẩn bị" items, copy per design 01; `checked` derives from the form (docs item is a manual tick). */
export function deriveChecklist(f: ChecklistInput): { id: string; label: string; checked: boolean }[] {
  return [
    { id: 'customer', label: 'Thông tin khách hàng (tên, mã, liên hệ)', checked: !!f.customerId },
    { id: 'address', label: 'Địa chỉ và vị trí công trình (tọa độ nếu có)', checked: !!f.address.trim() },
    { id: 'capacity', label: 'Công suất lắp đặt (kWp)', checked: parseDecimal(f.capacity) > 0 },
    { id: 'inverter', label: 'Thông tin inverter (hãng, model, số lượng)', checked: f.devices.length > 0 && f.devices.every((d) => d.model.trim() && d.serial.trim()) },
    { id: 'connection', label: 'Tài khoản kết nối (Huawei / Growatt / Deye) hoặc file dữ liệu (nếu upload thủ công)', checked: f.connectionTested },
    { id: 'docs', label: 'Các tài liệu liên quan (biên bản nghiệm thu, sơ đồ hệ thống, ... nếu có)', checked: f.docsReady },
  ];
}

/** "Xã A, Huyện B, Tỉnh Long An" → "Long An" (last comma part without a "Tỉnh"/"Thành phố" prefix); null when empty. */
export function deriveProvince(address: string): string | null {
  const last = address.split(',').map((s) => s.trim()).filter(Boolean).pop();
  if (!last) return null;
  return last.replace(/^(tỉnh|thành phố|tp\.?)\s+/i, '').trim() || null;
}

export interface FormValues {
  customerId: string; name: string; code: string; address: string; systemType: string; capacity: string; date: string;
  vendor: string; inverterCount: string; connectionStatus: string; notes: string; lat: string; lng: string; stage: string;
}
export type FormErrors = Partial<Record<'customerId' | 'name' | 'date' | 'address' | 'systemType' | 'capacity' | 'inverterCount' | 'vendor' | 'notes' | 'latitude' | 'longitude', string>>;

const REQUIRED_MSG: Record<'address' | 'systemType' | 'vendor' | 'inverterCount', string> = {
  address: 'Địa chỉ là bắt buộc', systemType: 'Vui lòng chọn loại hệ thống', vendor: 'Vui lòng chọn hãng inverter', inverterCount: 'Số lượng inverter phải là số nguyên lớn hơn 0',
};

/** Validation. Draft ("Lưu nháp") needs only customer + name; full save needs every starred field. Format errors apply to both. */
export function validateSite(v: FormValues, draft: boolean): FormErrors {
  const e: FormErrors = {};
  if (!v.customerId) e.customerId = 'Vui lòng chọn khách hàng';
  if (!v.name.trim()) e.name = 'Tên công trình là bắt buộc';
  if (v.notes.length > 500) e.notes = 'Ghi chú tối đa 500 ký tự';
  if (v.lat.trim() && !(Math.abs(parseDecimal(v.lat)) <= 90)) e.latitude = 'Vĩ độ từ -90 đến 90';
  if (v.lng.trim() && !(Math.abs(parseDecimal(v.lng)) <= 180)) e.longitude = 'Kinh độ từ -180 đến 180';
  const cap = parseDecimal(v.capacity);
  const count = parseDecimal(v.inverterCount);
  if (v.capacity.trim() && !(cap > 0)) e.capacity = 'Công suất phải là số lớn hơn 0';
  if (v.inverterCount.trim() && !(Number.isInteger(count) && count > 0)) e.inverterCount = REQUIRED_MSG.inverterCount;
  if (!draft) {
    if (!v.date) e.date = 'Ngày vận hành là bắt buộc (dd/MM/yyyy)';
    if (!v.address.trim()) e.address = REQUIRED_MSG.address;
    if (!v.systemType) e.systemType = REQUIRED_MSG.systemType;
    if (!v.vendor) e.vendor = REQUIRED_MSG.vendor;
    if (!v.capacity.trim()) e.capacity = 'Công suất là bắt buộc';
    if (!v.inverterCount.trim()) e.inverterCount = REQUIRED_MSG.inverterCount;
  }
  return e;
}

/** Draft body: only filled fields are sent (customerId + name always). */
export function buildDraftBody(v: FormValues) {
  const cap = parseDecimal(v.capacity);
  const count = parseDecimal(v.inverterCount);
  return {
    customerId: v.customerId, name: v.name.trim(),
    ...(v.code.trim() ? { code: v.code.trim() } : {}),
    ...(v.address.trim() ? { address: v.address.trim(), province: deriveProvince(v.address) } : {}),
    ...(cap > 0 ? { capacityKwp: cap } : {}),
    ...(v.date ? { commissioningDate: v.date } : {}),
    ...(v.systemType ? { systemType: v.systemType } : {}),
    ...(Number.isInteger(count) && count > 0 ? { inverterCount: count } : {}),
    ...(v.vendor ? { connectorVendor: v.vendor } : {}),
    ...(v.notes.trim() ? { notes: v.notes.trim() } : {}),
    ...(v.lat.trim() && v.lng.trim() ? { latitude: parseDecimal(v.lat), longitude: parseDecimal(v.lng) } : {}),
    connectionStatus: v.connectionStatus, lifecycleStage: v.stage,
  };
}
