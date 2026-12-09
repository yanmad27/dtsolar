import type { PlantStatus, Severity, TicketStatus } from './domain';

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  moi_tao: 'Mới tạo',
  dang_xu_ly: 'Đang xử lý',
  cho_khach_xac_nhan: 'Chờ khách xác nhận',
  hoan_thanh: 'Hoàn thành',
};
export const SEVERITY_LABELS: Record<Severity, string> = { cao: 'Cao', trung_binh: 'Trung bình', thap: 'Thấp' };
export const PLANT_STATUS_LABELS: Record<PlantStatus, string> = {
  hoat_dong: 'Hoạt động', giam_hieu_suat: 'Giảm hiệu suất', su_co: 'Sự cố',
};
