'use client';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import type { MonitoringRange } from '@dt/shared';
import { cn } from '@/core';

type PeriodRange = Exclude<MonitoringRange, 'day'>;

// same classes as the core DayNavigator so the pill matches it pixel for pixel
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-1';
const btn = cn('flex size-10 items-center justify-center text-muted hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40', FOCUS);

/** First day (`yyyy-MM-dd`) of the month/year containing `iso`; the API reads any day inside the period. */
export function periodStart(iso: string, range: PeriodRange): string {
  return range === 'month' ? `${iso.slice(0, 7)}-01` : `${iso.slice(0, 4)}-01-01`;
}

/** First day of the period `delta` steps from the one containing `iso` (Dec → Jan crosses the year). */
export function stepPeriod(iso: string, range: PeriodRange, delta: 1 | -1): string {
  const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7));
  const idx = range === 'month' ? y * 12 + (m - 1) + delta : (y + delta) * 12;
  return `${String(Math.floor(idx / 12)).padStart(4, '0')}-${String((idx % 12) + 1).padStart(2, '0')}-01`;
}

export function periodLabel(iso: string, range: PeriodRange): string {
  return range === 'month' ? `Tháng ${iso.slice(5, 7)}/${iso.slice(0, 4)}` : `Năm ${iso.slice(0, 4)}`;
}

/** Compact `‹ 📅 Tháng 01/2025 ›` / `‹ 📅 Năm 2025 ›`; prev/next step one month/year, next stops at the period containing `today`. */
export function PeriodNavigator({ value, range, today, onChange, className }: { value: string; range: PeriodRange; today?: string; onChange: (date: string) => void; className?: string }) {
  const unit = range === 'month' ? 'Tháng' : 'Năm';
  const next = stepPeriod(value, range, 1);
  return (
    <div role="group" aria-label={`Chọn ${unit.toLowerCase()}`} className={cn('inline-flex items-center divide-x divide-line rounded-control border border-line bg-surface', className)}>
      <button type="button" aria-label={`${unit} trước`} className={cn(btn, 'rounded-l-control')} onClick={() => onChange(stepPeriod(value, range, -1))}><ChevronLeft className="size-4" aria-hidden /></button>
      <span className="flex h-10 items-center gap-2 px-3 text-sm font-medium text-ink"><Calendar className="size-4 text-muted" aria-hidden />{periodLabel(value, range)}</span>
      <button type="button" aria-label={`${unit} sau`} className={cn(btn, 'rounded-r-control')} disabled={!!today && next > today} onClick={() => onChange(next)}><ChevronRight className="size-4" aria-hidden /></button>
    </div>
  );
}
