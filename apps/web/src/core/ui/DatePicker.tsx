'use client';
import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '../cn';
import { Field } from './Field';
import { controlBase, focusRing } from './styles';

/** Format an ISO date (yyyy-MM-dd) as dd/MM/yyyy. Returns '' for invalid input. */
export function formatDateVi(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

/** Parse dd/MM/yyyy to ISO yyyy-MM-dd. Returns null if malformed or not a real date. */
export function parseDateVi(text: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!m) return null;
  const [, d, mo, y] = m;
  const dt = new Date(Date.UTC(+y, +mo - 1, +d));
  if (dt.getUTCFullYear() !== +y || dt.getUTCMonth() !== +mo - 1 || dt.getUTCDate() !== +d) return null;
  return `${y}-${mo}-${d}`;
}

export const DATE_INVALID_MESSAGE = 'Ngày không hợp lệ, nhập theo dd/MM/yyyy';

/** Mask free typing into dd/MM/yyyy (digits only, slashes inserted). */
export function maskDateVi(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

/** Resolve typed text to the ISO value to emit and an optional Vietnamese error. Empty text clears the value. */
export function resolveDateText(text: string): { iso: string; error?: string } {
  if (!text.trim()) return { iso: '' };
  const iso = parseDateVi(text);
  return iso ? { iso } : { iso: '', error: DATE_INVALID_MESSAGE };
}

export interface DatePickerProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'type' | 'value' | 'onChange' | 'defaultValue'> {
  id: string;
  label: string;
  /** ISO yyyy-MM-dd (or '') — the value the API uses. */
  value: string;
  onChange: (iso: string) => void;
  error?: string;
  hint?: string;
  /** Icon inside the field, left. */
  leadingIcon?: ReactNode;
  /** Icon inside the field, right (decorative; with `triggerInField` the transparent calendar button stays clickable on top). */
  trailingIcon?: ReactNode;
  /** Calendar button inside the field (right) instead of a separate button beside it. */
  triggerInField?: boolean;
}

/**
 * Text input masked as dd/MM/yyyy regardless of browser locale; value in/out is ISO.
 * A button opens the native picker as a helper. Invalid text shows a Vietnamese error and emits ''.
 */
export function DatePicker({ id, label, value, onChange, error, hint, required, className, disabled, readOnly, leadingIcon, trailingIcon, triggerInField, ...rest }: DatePickerProps) {
  const [draft, setDraft] = useState(formatDateVi(value));
  const [localError, setLocalError] = useState<string | undefined>();
  const lastEmitted = useRef(value);
  const nativeRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLInputElement>(null);
  const invalid = resolveDateText(draft).error;
  // block native form submission while the text is not a valid date
  useEffect(() => { textRef.current?.setCustomValidity(invalid ?? ''); }, [invalid]);
  if (value !== lastEmitted.current) {
    // external change (reset / loaded data): resync the visible text
    lastEmitted.current = value;
    setDraft(formatDateVi(value));
    setLocalError(undefined);
  }
  const emit = (iso: string) => {
    lastEmitted.current = iso;
    onChange(iso);
  };
  const shownError = error ?? localError;
  return (
    <Field id={id} label={label} required={required} error={shownError} hint={hint ?? 'dd/MM/yyyy'}>
      <div className={cn('flex gap-2', (leadingIcon || trailingIcon || triggerInField) ? 'relative block' : undefined)}>
        {leadingIcon && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted [&>svg]:size-4" aria-hidden="true">{leadingIcon}</span>}
        {trailingIcon && <span className={cn('pointer-events-none absolute inset-y-0 flex items-center text-muted [&>svg]:size-4', 'right-3')} aria-hidden="true">{trailingIcon}</span>}
        <input
          ref={textRef}
          id={id}
          type="text"
          disabled={disabled}
          readOnly={readOnly}
          inputMode="numeric"
          autoComplete="off"
          placeholder="dd/MM/yyyy"
          maxLength={10}
          value={draft}
          required={required}
          aria-invalid={shownError ? true : undefined}
          aria-describedby={`${id}-msg`}
          className={cn(controlBase, 'h-10', leadingIcon ? 'pl-9' : undefined, triggerInField && 'pr-10', !!trailingIcon && !triggerInField && 'pr-9', className)}
          onChange={(e) => {
            const text = maskDateVi(e.target.value);
            setDraft(text);
            const r = resolveDateText(text);
            // only complete (or empty) input is validated while typing
            setLocalError(text.length === 10 ? r.error : undefined);
            if (r.iso !== lastEmitted.current) emit(r.iso); // partial/invalid text emits ''
          }}
          onBlur={() => setLocalError(resolveDateText(draft).error)}
          {...rest}
        />
        <button type="button" aria-label="Mở lịch" className={cn(triggerInField ? 'absolute inset-y-0 right-0 w-10 rounded-control' : 'rounded-control border border-line px-2 text-muted hover:bg-slate-50', focusRing)} disabled={disabled || readOnly} onClick={() => {
            if (!triggerInField) { nativeRef.current?.showPicker?.(); return; } // default path: unchanged
            // in-field trigger: showPicker when available; otherwise (missing/throws) keep focus on the visible text input
            try { nativeRef.current?.showPicker(); } catch { textRef.current?.focus(); }
          }}>
          {!triggerInField && '📅'}
        </button>
        <input
          ref={nativeRef}
          type="date"
          tabIndex={-1}
          disabled={disabled || readOnly}
          aria-hidden="true"
          className={cn('sr-only', triggerInField && '[&::-webkit-calendar-picker-indicator]:hidden')}
          data-native-date=""
          value={value}
          onChange={(e) => {
            setDraft(formatDateVi(e.target.value));
            setLocalError(undefined);
            emit(e.target.value);
          }}
        />
      </div>
    </Field>
  );
}
