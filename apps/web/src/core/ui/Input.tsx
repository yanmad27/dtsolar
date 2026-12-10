'use client';
import { useRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { cn } from '../cn';
import { Field } from './Field';
import { controlBase } from './styles';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  /** Icon shown inside the field, left. */
  leadingIcon?: ReactNode;
}

export function Input({ id, label, error, hint, required, className, leadingIcon, ...rest }: InputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const isNumber = rest.type === 'number' && rest.step !== 'any'; // step="any" has no step base: stepUp/stepDown would throw, so keep the native control
  // Number fields show the design's ⌃⌄ stepper glyph (design 01 "Số lượng inverter"); it drives the native stepUp/stepDown so min/max/step and onChange behave as before.
  const step = (dir: 'up' | 'down') => {
    const el = ref.current;
    if (!el || el.disabled || el.readOnly) return;
    try { if (dir === 'up') el.stepUp(); else el.stepDown(); } catch { return; }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.focus();
  };
  const stepBtn = 'flex h-3.5 w-6 items-center justify-center rounded text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600';
  return (
    <Field id={id} label={label} required={required} error={error} hint={hint}>
      <div className="relative">
        {leadingIcon && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted [&>svg]:h-4 [&>svg]:w-4" aria-hidden="true">{leadingIcon}</span>}
        <input ref={ref} id={id} required={required} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${id}-msg` : undefined} className={cn(controlBase, 'h-10', leadingIcon ? 'pl-9' : undefined, isNumber && 'pr-9 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none', className)} {...rest} />
        {isNumber && !rest.disabled && !rest.readOnly && (
          <span className="absolute inset-y-0 right-1.5 flex flex-col items-center justify-center">
            <button type="button" tabIndex={-1} aria-label="Tăng" onClick={() => step('up')} className={stepBtn}><ChevronUp size={14} strokeWidth={2.25} aria-hidden="true" /></button>
            <button type="button" tabIndex={-1} aria-label="Giảm" onClick={() => step('down')} className={stepBtn}><ChevronDown size={14} strokeWidth={2.25} aria-hidden="true" /></button>
          </span>
        )}
      </div>
    </Field>
  );
}
