/** Onboarding contract (tour + setup checklist). IDs are decimal strings; copy is Vietnamese. */
export type TourStatus = 'pending' | 'in_progress' | 'completed' | 'skipped';

export enum OnboardingItemKey {
  CREATE_CUSTOMER = 'create_customer',
  ADD_SITE = 'add_site',
  VIEW_MONITORING = 'view_monitoring',
  TRY_AI_ANALYSIS = 'try_ai_analysis',
  CREATE_TICKET = 'create_ticket',
}

export interface OnboardingItemDef { label: string; hint: string; href: string; /** Permission code needed to do it; the item is hidden without it. */ requires?: string; optional?: boolean }

export const ONBOARDING_ITEMS: Record<OnboardingItemKey, OnboardingItemDef> = {
  [OnboardingItemKey.CREATE_CUSTOMER]: { label: 'Tạo khách hàng đầu tiên', hint: 'Thêm khách hàng để gắn công trình điện mặt trời.', href: '/customers', requires: 'customers:write' },
  [OnboardingItemKey.ADD_SITE]: { label: 'Thêm công trình', hint: 'Khai báo công suất, hãng inverter và số serial.', href: '/projects/add', requires: 'sites:write' },
  [OnboardingItemKey.VIEW_MONITORING]: { label: 'Xem giám sát công trình', hint: 'Mở biểu đồ sản lượng theo ngày, tháng, năm.', href: '/monitoring', requires: 'monitoring:read' },
  [OnboardingItemKey.TRY_AI_ANALYSIS]: { label: 'Thử phân tích nguyên nhân bằng AI', hint: 'Xem bằng chứng và độ tin cậy của AI cho một cảnh báo.', href: '/alerts-analysis', requires: 'alerts:analyze', optional: true },
  [OnboardingItemKey.CREATE_TICKET]: { label: 'Tạo phiếu bảo trì', hint: 'Giao kỹ thuật viên xử lý và theo dõi đến khi hoàn thành.', href: '/maintenance', requires: 'tickets:write' },
};

export interface TourStep { key: string; /** CSS selector of the element to highlight. */ target: string; title: string; body: string }

export const TOUR_STEPS: TourStep[] = [
  { key: 'dashboard', target: 'a[href="/dashboard"]', title: 'Tổng quan', body: 'Xem nhanh số công trình, sản lượng và cảnh báo đang mở.' },
  { key: 'customers', target: 'a[href="/customers"]', title: 'Khách hàng', body: 'Quản lý danh sách khách hàng và thông tin liên hệ.' },
  { key: 'projects', target: 'a[href="/projects"]', title: 'Công trình', body: 'Thêm công trình, khai báo công suất và hãng inverter.' },
  { key: 'monitoring', target: 'a[href="/monitoring"]', title: 'Giám sát', body: 'Theo dõi sản lượng theo ngày, tháng, năm của từng công trình.' },
  { key: 'alerts', target: 'a[href="/alerts-analysis"]', title: 'Cảnh báo', body: 'AI phân tích nguyên nhân kèm bằng chứng và độ tin cậy.' },
  { key: 'maintenance', target: 'a[href="/maintenance"]', title: 'Bảo trì', body: 'Tạo phiếu, giao kỹ thuật viên và theo dõi đến khi hoàn thành.' },
  { key: 'support', target: '[data-tour="support-widget"]', title: 'Trợ giúp', body: 'Hỏi cách dùng hoặc báo lỗi ngay trong ứng dụng.' },
];

export type OnboardingEvent = 'monitoring_viewed';

export interface OnboardingItemDto { key: OnboardingItemKey; done: boolean; doneAt: string | null }
export interface OnboardingDto {
  tour: { status: TourStatus; step: number; shouldAutoStart: boolean };
  checklist: { dismissed: boolean; done: number; total: number; items: OnboardingItemDto[] };
}
export interface UpdateOnboardingRequest { tour?: { status: TourStatus; step?: number }; checklistDismissed?: boolean; reset?: boolean }
export interface OnboardingEventRequest { event: OnboardingEvent }
