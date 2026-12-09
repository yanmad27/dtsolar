export type Tone = 'neutral' | 'success' | 'info' | 'warning' | 'danger';
export interface StatusMeta { label: string; tone: Tone }

export const toneClass: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700',
  success: 'bg-brand-100 text-brand-700',
  info: 'bg-sev-low-bg text-sev-low',
  warning: 'bg-sev-medium-bg text-sev-medium',
  danger: 'bg-sev-high-bg text-sev-high',
};

export const severityStatus: Record<string, StatusMeta> = {
  cao: { label: 'Cao', tone: 'danger' },
  trung_binh: { label: 'Trung bình', tone: 'warning' },
  thap: { label: 'Thấp', tone: 'info' },
};

export const ticketStatus: Record<string, StatusMeta> = {
  moi_tao: { label: 'Mới tạo', tone: 'info' },
  dang_xu_ly: { label: 'Đang xử lý', tone: 'warning' },
  cho_khach_xac_nhan: { label: 'Chờ khách xác nhận', tone: 'neutral' },
  hoan_thanh: { label: 'Hoàn thành', tone: 'success' },
};

export const siteStatus: Record<string, StatusMeta> = {
  dang_hoat_dong: { label: 'Đang hoạt động', tone: 'success' },
  giam_hieu_suat: { label: 'Giảm hiệu suất', tone: 'warning' },
  su_co: { label: 'Sự cố', tone: 'danger' },
  ngung_hoat_dong: { label: 'Ngừng hoạt động', tone: 'neutral' },
};

export type StatusKind = 'severity' | 'ticket' | 'site';
const maps: Record<StatusKind, Record<string, StatusMeta>> = { severity: severityStatus, ticket: ticketStatus, site: siteStatus };

export function resolveStatus(kind: StatusKind, value: string): StatusMeta {
  return maps[kind][value] ?? { label: value, tone: 'neutral' };
}
