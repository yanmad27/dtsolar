export type Tone = 'neutral' | 'success' | 'info' | 'warning' | 'danger';
export type StatusIcon = 'alert' | 'info' | 'flag' | 'clock' | 'check' | 'pause' | 'building' | 'home' | 'dot';
export interface StatusMeta { label: string; tone: Tone; icon?: StatusIcon }

export const toneClass: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700',
  success: 'bg-brand-100 text-brand-700',
  info: 'bg-sev-low-bg text-sev-low',
  warning: 'bg-sev-medium-bg text-sev-medium',
  danger: 'bg-sev-high-bg text-sev-high',
};

export const severityStatus: Record<string, StatusMeta> = {
  cao: { label: 'Cao', tone: 'danger', icon: 'alert' },
  trung_binh: { label: 'Trung bình', tone: 'warning', icon: 'info' },
  thap: { label: 'Thấp', tone: 'info', icon: 'info' },
};

export const ticketStatus: Record<string, StatusMeta> = {
  moi_tao: { label: 'Mới tạo', tone: 'info', icon: 'dot' },
  dang_xu_ly: { label: 'Đang xử lý', tone: 'warning', icon: 'clock' },
  cho_khach_xac_nhan: { label: 'Chờ khách xác nhận', tone: 'neutral', icon: 'pause' },
  hoan_thanh: { label: 'Hoàn thành', tone: 'success', icon: 'check' },
};

export const siteStatus: Record<string, StatusMeta> = {
  dang_hoat_dong: { label: 'Đang hoạt động', tone: 'success' },
  giam_hieu_suat: { label: 'Giảm hiệu suất', tone: 'warning' },
  su_co: { label: 'Sự cố', tone: 'danger' },
  ngung_hoat_dong: { label: 'Ngừng hoạt động', tone: 'neutral' },
};

export const priorityStatus: Record<string, StatusMeta> = {
  cao: { label: 'Cao', tone: 'danger', icon: 'flag' },
  trung_binh: { label: 'Trung bình', tone: 'warning', icon: 'flag' },
  thap: { label: 'Thấp', tone: 'info', icon: 'flag' },
};

export const customerStatus: Record<string, StatusMeta> = {
  dang_hoat_dong: { label: 'Đang hoạt động', tone: 'success', icon: 'dot' },
  tam_ngung: { label: 'Tạm ngừng', tone: 'warning', icon: 'pause' },
};

export const customerType: Record<string, StatusMeta> = {
  doanh_nghiep: { label: 'Doanh nghiệp', tone: 'info', icon: 'building' },
  ho_san_xuat: { label: 'Hộ sản xuất', tone: 'success', icon: 'home' },
};

export type StatusKind = 'severity' | 'ticket' | 'site' | 'priority' | 'customerStatus' | 'customerType';
const maps: Record<StatusKind, Record<string, StatusMeta>> = { severity: severityStatus, ticket: ticketStatus, site: siteStatus, priority: priorityStatus, customerStatus, customerType };

export function resolveStatus(kind: StatusKind, value: string): StatusMeta {
  return maps[kind][value] ?? { label: value, tone: 'neutral' };
}
