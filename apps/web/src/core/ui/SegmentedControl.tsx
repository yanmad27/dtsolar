'use client';
import { useRef, type ReactNode } from 'react';
import { cn } from '../cn';
import { focusRing } from './styles';

export interface SegmentOption<T extends string = string> { value: T; label: string; icon?: ReactNode; disabled?: boolean }

export interface SegmentedControlProps<T extends string = string> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Accessible name of the radiogroup. */
  label: string;
  className?: string;
}

/** Radiogroup of buttons: roving tabindex, ←/↑ and →/↓ move and select (wrapping), Home/End jump. */
export function SegmentedControl<T extends string = string>({ options, value, onChange, label, className }: SegmentedControlProps<T>) {
  const ref = useRef<HTMLDivElement>(null);
  const enabled = options.filter((o) => !o.disabled);
  const select = (o: SegmentOption<T>) => {
    onChange(o.value);
    ref.current?.querySelector<HTMLElement>(`[data-value="${o.value}"]`)?.focus();
  };
  const onKey = (e: React.KeyboardEvent) => {
    const i = enabled.findIndex((o) => o.value === value);
    let t: SegmentOption<T> | undefined;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') t = enabled[(i + 1) % enabled.length];
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') t = enabled[(i - 1 + enabled.length) % enabled.length];
    else if (e.key === 'Home') t = enabled[0];
    else if (e.key === 'End') t = enabled[enabled.length - 1];
    if (t) { e.preventDefault(); select(t); }
  };
  const tabStop = enabled.some((o) => o.value === value) ? value : enabled[0]?.value;
  return (
    <div ref={ref} role="radiogroup" aria-label={label} onKeyDown={onKey} className={cn('inline-flex rounded-control border border-line bg-surface p-0.5', className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} data-value={o.value} disabled={o.disabled} tabIndex={o.value === tabStop ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cn('inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50', focusRing,
              on ? 'border border-brand-600/40 bg-brand-50 text-brand-700' : 'border border-transparent text-muted hover:bg-slate-100')}>
            {o.icon && <span aria-hidden className="[&>svg]:size-4">{o.icon}</span>}{o.label}
          </button>
        );
      })}
    </div>
  );
}
