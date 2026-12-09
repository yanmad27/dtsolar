'use client';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../cn';
import { addVnDays, formatVnDate } from '../date';
import { Popover } from '../overlay/Popover';
import { DatePickerCalendar } from './DatePickerCalendar';
import { focusRing } from './styles';

export interface DayNavigatorProps {
  /** `yyyy-MM-dd` Vietnam day. */
  value: string;
  onChange: (date: string) => void;
  /** The org's today, highlighted in the calendar. */
  today?: string;
  min?: string;
  max?: string;
  className?: string;
}

const btn = cn('flex size-10 items-center justify-center text-muted hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40', focusRing);

/** Compact bordered `‹ 📅 Ngày 20/01/2025 ›` with a calendar popover; prev/next step whole calendar days. */
export function DayNavigator({ value, onChange, today, min, max, className }: DayNavigatorProps) {
  const prev = addVnDays(value, -1), next = addVnDays(value, 1);
  return (
    <div role="group" aria-label="Chọn ngày" className={cn('inline-flex items-center divide-x divide-line rounded-control border border-line bg-surface', className)}>
      <button type="button" aria-label="Ngày trước" className={cn(btn, 'rounded-l-control')} disabled={!!min && prev < min} onClick={() => onChange(prev)}><ChevronLeft className="size-4" aria-hidden /></button>
      <Popover
        label="Lịch chọn ngày" initialFocus="none"
        trigger={(p) => (
          <button {...p} type="button" className={cn('flex h-10 items-center gap-2 px-3 text-sm font-medium text-ink hover:bg-slate-50', focusRing)}>
            <Calendar className="size-4 text-muted" aria-hidden />Ngày {formatVnDate(value)}
          </button>
        )}
      >
        {(close) => <DatePickerCalendar autoFocus value={value} today={today} min={min} max={max} onSelect={(d) => { onChange(d); close(); }} />}
      </Popover>
      <button type="button" aria-label="Ngày sau" className={cn(btn, 'rounded-r-control')} disabled={!!max && next > max} onClick={() => onChange(next)}><ChevronRight className="size-4" aria-hidden /></button>
    </div>
  );
}
