import { appError } from '../../core/errors';
import { addDays, daysBetween, isValidDate, localDateOf, localDayStart } from '../telemetry/time';

export interface DayWindow {
  /** Inclusive first / last VN day (`yyyy-MM-dd`). */
  firstDay: string;
  lastDay: string;
  /** `[from, to)` UTC instants (VN midnights). */
  from: Date;
  to: Date;
  days: number;
}

/**
 * Resolves the selected VN day(s): `date=YYYY-MM-DD`, or `from`/`to` (`YYYY-MM-DD` = that VN midnight, or an ISO instant) that MUST sit at VN
 * midnight (`from` inclusive, `to` exclusive, like customers F6). Default = the org-now VN day. 400 for anything else.
 */
export function resolveDayWindow(q: { date?: string; from?: string; to?: string }, today: string, maxDays: number): DayWindow {
  const bad = (m: string) => appError('VALIDATION', m);
  if (q.date && (q.from || q.to)) throw bad('Chỉ dùng date hoặc from/to');
  if (!!q.from !== !!q.to) throw bad('Cần cung cấp cả ngày bắt đầu và ngày kết thúc');
  let firstDay = today;
  let lastDay = today;
  if (q.date) {
    if (!isValidDate(q.date)) throw bad('Ngày không hợp lệ');
    firstDay = q.date; lastDay = q.date;
  } else if (q.from && q.to) {
    const bound = (v: string): Date => {
      if (!isValidDate(v.slice(0, 10))) throw bad('Ngày không hợp lệ');
      const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? localDayStart(v) : new Date(v);
      if (Number.isNaN(d.getTime())) throw bad('Ngày không hợp lệ');
      if (d.getTime() !== localDayStart(localDateOf(d)).getTime()) throw bad('Mốc thời gian phải là 00:00 giờ Việt Nam');
      return d;
    };
    const f = bound(q.from); const t = bound(q.to);
    if (t <= f) throw bad('Khoảng thời gian không hợp lệ');
    firstDay = localDateOf(f); lastDay = addDays(localDateOf(t), -1);
  }
  const days = daysBetween(firstDay, lastDay) + 1;
  if (days > maxDays) throw bad(maxDays === 1 ? 'Chỉ chọn một ngày' : `Tối đa ${maxDays} ngày`);
  if (Number(firstDay.slice(0, 4)) < 2000 || Number(lastDay.slice(0, 4)) > 2100) throw bad('Ngày không hợp lệ');
  return { firstDay, lastDay, from: localDayStart(firstDay), to: localDayStart(addDays(lastDay, 1)), days };
}
