import type { SelectHTMLAttributes } from 'react';
import { cn } from '../cn';
import { Field } from './Field';
import { controlBase } from './styles';

export interface SelectOption {
  value: string;
  label: string;
}
export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  id: string;
  label: string;
  options: SelectOption[];
  /** Empty-option text; `false` renders no empty option (for required selects that always hold a value). */
  placeholder?: string | false;
  error?: string;
  hint?: string;
}

export function Select({ id, label, options, placeholder = 'Chọn...', error, hint, required, className, ...rest }: SelectProps) {
  const current = rest.value ?? rest.defaultValue;
  const unmatched = placeholder === false && current !== undefined && !options.some((o) => o.value === String(current));
  return (
    <Field id={id} label={label} required={required} error={error} hint={hint}>
      <select id={id} required={required} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${id}-msg` : undefined} className={cn(controlBase, className)} {...rest}>
        {placeholder !== false && <option value="">{placeholder}</option>}
        {unmatched && <option value={String(current)} disabled hidden>Chọn...</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </Field>
  );
}
