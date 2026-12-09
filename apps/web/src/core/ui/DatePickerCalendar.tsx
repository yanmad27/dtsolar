'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../cn';
import { addVnDays, isVnDate } from '../date';
import { focusRing } from './styles';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

const parts = (d: string) => { const [y, m, day] = d.split('-').map(Number); return { y, m, day }; };
const pad = (n: number) => String(n).padStart(2, '0');
const monthOf = (d: string) => d.slice(0, 7);
/** Shift a `yyyy-MM-dd` by whole months, clamping the day to the target month's length. */
export function addVnMonths(date: string, months: number): string {
  const { y, m, day } = parts(date);
  const t = y * 12 + (m - 1) + months;
  const ny = Math.floor(t / 12), nm = (t % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${pad(nm)}-${pad(Math.min(day, last))}`;
}
/** Monday-first weeks (7 days each) covering the month of `date`; days outside the month are included to fill rows. */
export function monthGrid(date: string): string[][] {
  const { y, m } = parts(date);
  const first = `${y}-${pad(m)}-01`;
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; // Monday = 0
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const rows = Math.ceil((lead + days) / 7);
  const start = addVnDays(first, -lead);
  return Array.from({ length: rows }, (_, r) => Array.from({ length: 7 }, (_, c) => addVnDays(start, r * 7 + c)));
}

export interface DatePickerCalendarProps {
  /** Single selected day (`yyyy-MM-dd`). */
  value?: string;
  /** Highlighted range (inclusive); `to` may be absent while the user is picking. */
  range?: { from: string; to?: string };
  onSelect: (date: string) => void;
  /** Day that opens in view / is focusable first. Defaults to `value`, `range.from`, then `today`. */
  focusDate?: string;
  /** The org's today (from `useOrgNow`) — only used for the "today" ring and as a last-resort anchor. */
  today?: string;
  min?: string;
  max?: string;
  className?: string;
  /** Focus the roving day on mount (used inside popovers). */
  autoFocus?: boolean;
}

/**
 * Month grid (Monday first) with a roving-tabindex keyboard model:
 * ←/→ ±1 day, ↑/↓ ±7 days, Home/End start/end of week, PageUp/PageDown ±1 month, Enter/Space select.
 */
export function DatePickerCalendar({ value, range, onSelect, focusDate, today, min, max, className, autoFocus }: DatePickerCalendarProps) {
  const clamp = (d: string) => (min && d < min ? min : max && d > max ? max : d);
  const anchor = clamp([focusDate, value, range?.from, today].find((d) => d && isVnDate(d)) ?? '1970-01-01');
  const [focus, setFocus] = useState(anchor);
  const grid = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useEffect(() => { if (autoFocus) grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const disabled = (d: string) => (!!min && d < min) || (!!max && d > max);
  const go = (d: string) => { if (disabled(d)) return; moved.current = true; setFocus(d); };
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-date="${focus}"]`)?.focus();
  }, [focus]);

  const onKey = (e: React.KeyboardEvent) => {
    const step: Record<string, string | undefined> = {
      ArrowLeft: addVnDays(focus, -1), ArrowRight: addVnDays(focus, 1),
      ArrowUp: addVnDays(focus, -7), ArrowDown: addVnDays(focus, 7),
      Home: addVnDays(focus, -((new Date(`${focus}T00:00:00Z`).getUTCDay() + 6) % 7)),
      End: addVnDays(focus, 6 - ((new Date(`${focus}T00:00:00Z`).getUTCDay() + 6) % 7)),
      PageUp: addVnMonths(focus, -1), PageDown: addVnMonths(focus, 1),
    };
    const next = step[e.key];
    if (next) { e.preventDefault(); go(e.key.startsWith('Page') ? clamp(next) : next); }
  };

  const rows = monthGrid(focus);
  const { y, m } = parts(focus);
  const monthStart = `${y}-${pad(m)}-01`;
  const prevEnd = addVnDays(monthStart, -1);
  const nextStart = addVnDays(monthStart, new Date(Date.UTC(y, m, 0)).getUTCDate());
  const goMonth = (n: number) => { setFocus(clamp(addVnMonths(focus, n))); };
  const lo = range && range.to ? (range.from <= range.to ? range.from : range.to) : range?.from;
  const hi = range && range.to ? (range.from <= range.to ? range.to : range.from) : range?.from;
  return (
    <div className={cn('w-[17.5rem] p-3', className)}>
      <div className="mb-2 flex items-center justify-between">
        <button type="button" aria-label="Tháng trước" className={cn('rounded-control p-1 text-muted hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40', focusRing)} disabled={!!min && prevEnd < min} onClick={() => goMonth(-1)}><ChevronLeft className="size-4" aria-hidden /></button>
        <div className="text-sm font-semibold text-ink" aria-live="polite">Tháng {pad(m)}/{y}</div>
        <button type="button" aria-label="Tháng sau" className={cn('rounded-control p-1 text-muted hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40', focusRing)} disabled={!!max && nextStart > max} onClick={() => goMonth(1)}><ChevronRight className="size-4" aria-hidden /></button>
      </div>
      <div ref={grid} role="grid" aria-label={`Tháng ${pad(m)}/${y}`} onKeyDown={onKey}>
        <div role="row" className="grid grid-cols-7">
          {WEEKDAYS.map((w) => <div key={w} role="columnheader" className="py-1 text-center text-xs font-medium text-muted">{w}</div>)}
        </div>
        {rows.map((week) => (
          <div role="row" key={week[0]} className="grid grid-cols-7">
            {week.map((d) => {
              const inMonth = monthOf(d) === monthOf(focus);
              const selected = d === value || d === lo || d === hi;
              const inRange = !!lo && !!hi && d > lo && d < hi;
              return (
                <div role="gridcell" key={d} aria-selected={selected || undefined} className={cn('flex justify-center', inRange && 'bg-brand-50')}>
                  <button
                    type="button" data-date={d} tabIndex={d === focus ? 0 : -1} disabled={disabled(d)}
                    aria-label={`${pad(parts(d).day)}/${pad(parts(d).m)}/${parts(d).y}`} aria-current={d === today ? 'date' : undefined}
                    onFocus={() => setFocus(d)}
                    onClick={() => { setFocus(d); onSelect(d); }}
                    className={cn('size-8 rounded-full text-sm', focusRing,
                      inMonth ? 'text-ink' : 'text-muted/50',
                      !selected && 'hover:bg-slate-100',
                      d === today && !selected && 'ring-1 ring-brand-600',
                      selected && 'bg-brand-600 font-semibold text-white',
                      'disabled:cursor-not-allowed disabled:opacity-40')}
                  >{parts(d).day}</button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
