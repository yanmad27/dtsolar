import { type TicketDto, type TicketKpis, type TicketStatus } from '@dt/shared';
import { addVnDays, formatVnDate, formatVnInstant, type DayRange } from '@/core';

export type CardDateTone = 'normal' | 'overdue' | 'today' | 'done' | 'none';
export interface CardDate { text: string; tone: CardDateTone }

/** B:05-4/5: done cards show the completion date (green check); otherwise the due date, red when strictly past or due today ("(Hôm nay)"). `today` = the org's VN day `yyyy-MM-dd`. */
export function cardDate(t: Pick<TicketDto, 'status' | 'dueDate' | 'completedAt'>, today: string | null, opts: { todaySuffix?: boolean } = {}): CardDate {
  if (t.status === 'hoan_thanh' && t.completedAt) return { text: formatVnInstant(new Date(t.completedAt)), tone: 'done' };
  if (!t.dueDate) return { text: '–', tone: 'none' };
  const text = formatVnDate(t.dueDate);
  if (!today) return { text, tone: 'normal' };
  if (t.status !== 'hoan_thanh' && t.dueDate < today) return { text, tone: 'overdue' };
  if (t.status !== 'hoan_thanh' && t.dueDate === today) return { text: opts.todaySuffix === false ? text : `${text} (Hôm nay)`, tone: 'today' };
  return { text, tone: 'normal' };
}

/** Days covered by the inclusive UI range (7 for "7 ngày qua"). */
export function rangeDays(r: DayRange): number {
  let n = 1;
  for (let d = r.from; d < r.to && n < 1000; d = addVnDays(d, 1)) n++;
  return n;
}

export interface KpiDelta { delta?: number; deltaAbs: number }
/** Change vs the previous window; the percentage is omitted when the previous value is 0. */
export function kpiDelta(cur: number, prev: number): KpiDelta {
  return { deltaAbs: cur - prev, ...(prev !== 0 ? { delta: ((cur - prev) / prev) * 100 } : {}) };
}

export const KPI_FIELDS: { key: keyof TicketKpis; label: string; invert?: boolean }[] = [
  { key: 'open', label: 'Phiếu mở' },
  { key: 'inProgress', label: 'Đang xử lý' },
  { key: 'overdue', label: 'Quá hạn', invert: true },
  { key: 'completed', label: 'Hoàn thành tuần này' },
];

export const BOARD_COLUMNS: { status: TicketStatus; tone: 'neutral' | 'info' | 'warning' | 'success' }[] = [
  { status: 'moi_tao', tone: 'neutral' },
  { status: 'dang_xu_ly', tone: 'info' },
  { status: 'cho_khach_xac_nhan', tone: 'warning' },
  { status: 'hoan_thanh', tone: 'success' },
];

export const VIEW_KEY = 'maintenance.view';
export type MaintenanceView = 'board' | 'list';
export function readView(): MaintenanceView {
  try { return globalThis.localStorage?.getItem(VIEW_KEY) === 'list' ? 'list' : 'board'; } catch { return 'board'; }
}
export function writeView(v: MaintenanceView): void {
  try { globalThis.localStorage?.setItem(VIEW_KEY, v); } catch { /* storage unavailable: the choice just is not remembered */ }
}
