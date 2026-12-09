import type { InputHTMLAttributes } from 'react';
import { cn } from '../cn';
import { Field } from './Field';
import { controlBase } from './styles';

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

export interface DatePickerProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'type' | 'value' | 'onChange' | 'defaultValue'> {
  id: string;
  label: string;
  /** ISO yyyy-MM-dd (or '') — the value the API uses. */
  value: string;
  onChange: (iso: string) => void;
  error?: string;
  hint?: string;
}

/**
 * Native date input (keyboard + screen-reader friendly); value is ISO.
 * The hint shows the dd/MM/yyyy rendering, the display format required by the product.
 */
export function DatePicker({ id, label, value, onChange, error, hint, required, className, ...rest }: DatePickerProps) {
  const shown = formatDateVi(value);
  return (
    <Field id={id} label={label} required={required} error={error} hint={hint ?? (shown ? `Ngày: ${shown}` : 'dd/MM/yyyy')}>
      <input id={id} type="date" value={value} required={required} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined} aria-describedby={`${id}-msg`} className={cn(controlBase, className)} {...rest} />
    </Field>
  );
}
