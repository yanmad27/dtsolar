import type { Severity } from '@dt/shared';

/** Checklist template offered by "Tạo phiếu bảo trì" (design 05): plain starting items the user can keep or clear. */
export const CHECKLIST_TEMPLATE = ['Kiểm tra hiện trạng thiết bị', 'Xác định nguyên nhân sự cố', 'Khắc phục / thay thế', 'Kiểm tra sau xử lý và nghiệm thu'] as const;
export const PRIORITY_OPTIONS: { value: Severity; label: string }[] = [
  { value: 'cao', label: 'Cao' }, { value: 'trung_binh', label: 'Trung bình' }, { value: 'thap', label: 'Thấp' },
];

export interface CreateForm { siteId: string; alertId: string; title: string; issue: string; priority: Severity; assigneeId: string; dueDate: string; useTemplate: boolean }
export const EMPTY_FORM: CreateForm = { siteId: '', alertId: '', title: '', issue: '', priority: 'trung_binh', assigneeId: '', dueDate: '', useTemplate: true };

/** Field errors in Vietnamese; `today` (org VN day) bounds the due date. A chosen alert supplies site and title server-side. */
export function validateCreate(f: CreateForm, today: string | null): Partial<Record<'siteId' | 'title' | 'dueDate', string>> {
  const e: Partial<Record<'siteId' | 'title' | 'dueDate', string>> = {};
  if (!f.siteId && !f.alertId) e.siteId = 'Vui lòng chọn công trình';
  if (!f.alertId && !f.title.trim()) e.title = 'Vui lòng nhập tiêu đề phiếu';
  if (f.title.length > 200) e.title = 'Tiêu đề tối đa 200 ký tự';
  if (f.dueDate && today && f.dueDate < today) e.dueDate = 'Hạn xử lý không được trước hôm nay';
  return e;
}

/** Request body: the alert (when picked) is the source of site/title/priority unless the user overrides title/priority. */
export function toCreateInput(f: CreateForm, base: { alertSeverity?: Severity }) {
  return {
    ...(f.alertId ? { alertId: f.alertId } : { siteId: f.siteId }),
    ...(f.title.trim() ? { title: f.title.trim() } : {}),
    ...(f.issue.trim() ? { issue: f.issue.trim() } : {}),
    priority: f.alertId && !f.title.trim() && f.priority === (base.alertSeverity ?? f.priority) ? undefined : f.priority,
    ...(f.assigneeId ? { assigneeId: f.assigneeId } : {}),
    ...(f.dueDate ? { dueDate: f.dueDate } : {}),
    ...(f.useTemplate ? { checklist: CHECKLIST_TEMPLATE.map((text) => ({ text, done: false })) } : {}),
  };
}
