'use client';
import { Calendar, ChevronDown } from 'lucide-react';
import { cn } from '../cn';
import { RANGE_PRESETS, formatRange, resolvePreset, toApiRange, vnDateOf, type ApiRange, type RangePresetId } from '../date';
import { Popover } from '../overlay/Popover';
import { DatePickerCalendar } from './DatePickerCalendar';
import { focusRing } from './styles';
import { useState } from 'react';

export interface DateRangeValue {
  preset: RangePresetId | 'custom';
  /** Inclusive UI days `yyyy-MM-dd`. */
  from: string;
  to: string;
}

/** The value for a preset resolved against the org's now. */
export function presetValue(id: RangePresetId, now: Date): DateRangeValue {
  return { preset: id, ...resolvePreset(id, now) };
}
/** Face text: `7 ngày qua (14/01/2025 – 20/01/2025)` / `Tùy chọn (…)`. */
export function rangeValueLabel(v: DateRangeValue): string {
  const name = v.preset === 'custom' ? 'Tùy chọn' : RANGE_PRESETS.find((p) => p.id === v.preset)?.label ?? '';
  return `${name} ${formatRange(v)}`;
}

export interface DateRangePickerProps {
  value: DateRangeValue;
  /** `api` is the K1 conversion: `from` inclusive, `to` EXCLUSIVE (next VN midnight). */
  onChange: (value: DateRangeValue, api: ApiRange) => void;
  /** The org's now (`useOrgNow().now`). `null` while loading: presets are disabled, no device-clock fallback. */
  now: Date | null;
  label?: string;
  className?: string;
}

/** Preset ranges plus a custom two-click range in a calendar popover. The end day shown and stored is inclusive. */
export function DateRangePicker({ value, onChange, now, label = 'Khoảng thời gian', className }: DateRangePickerProps) {
  const [pending, setPending] = useState<string | null>(null); // first click of a custom range
  const emit = (v: DateRangeValue) => onChange(v, toApiRange(v));
  return (
    <Popover
      align="start" label={label} className={className} initialFocus="none"
      onOpenChange={(o) => { if (!o) setPending(null); }}
      trigger={(p) => (
        <button {...p} type="button" aria-label={`${label}: ${rangeValueLabel(value)}`}
          className={cn('flex h-10 items-center gap-2 rounded-control border border-line bg-surface px-3 text-sm text-ink hover:bg-slate-50', focusRing)}>
          <Calendar className="size-4 text-muted" aria-hidden />
          <span>{rangeValueLabel(value)}</span>
          <ChevronDown className="size-4 text-muted" aria-hidden />
        </button>
      )}
    >
      {(close) => (
        <div className="flex">
          <div className="flex w-36 flex-col gap-0.5 border-r border-line p-2" role="group" aria-label="Khoảng nhanh">
            {RANGE_PRESETS.map((pr) => (
              <button key={pr.id} type="button" disabled={!now} aria-pressed={value.preset === pr.id}
                className={cn('rounded-control px-2 py-1.5 text-left text-sm hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50', focusRing, value.preset === pr.id && 'bg-brand-50 font-semibold text-brand-700')}
                onClick={() => { if (now) { emit(presetValue(pr.id, now)); close(); } }}>{pr.label}</button>
            ))}
            <div className={cn('rounded-control px-2 py-1.5 text-sm', value.preset === 'custom' ? 'bg-brand-50 font-semibold text-brand-700' : 'text-muted')}>Tùy chọn</div>
          </div>
          <DatePickerCalendar
            autoFocus
            today={now ? vnDateOf(now) : undefined}
            focusDate={value.from}
            range={pending ? { from: pending } : { from: value.from, to: value.to }}
            onSelect={(d) => {
              if (!pending) { setPending(d); return; }
              const [from, to] = d < pending ? [d, pending] : [pending, d];
              setPending(null);
              emit({ preset: 'custom', from, to });
              close();
            }}
          />
        </div>
      )}
    </Popover>
  );
}
