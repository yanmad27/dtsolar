import { useState, type TextareaHTMLAttributes } from 'react';
import { cn } from '../cn';
import { Field } from './Field';
import { controlBase } from './styles';

export interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  /** Shows a `93/500` counter. Soft limit: typing is not blocked (use `maxLength` for that); over the limit the counter turns red and the field is invalid. */
  limit?: number;
}

export function Textarea({ id, label, error, hint, required, className, rows = 3, limit, onChange, ...rest }: TextareaProps) {
  const [len, setLen] = useState(String(rest.value ?? rest.defaultValue ?? '').length);
  const count = rest.value !== undefined ? String(rest.value).length : len;
  const over = limit !== undefined && count > limit;
  const invalid = !!error || over;
  const described = [error || hint ? `${id}-msg` : '', limit !== undefined ? `${id}-count` : ''].filter(Boolean).join(' ') || undefined;
  return (
    <Field id={id} label={label} required={required} error={error} hint={hint}>
      <textarea id={id} rows={rows} required={required} aria-invalid={invalid ? true : undefined} aria-describedby={described} className={cn(controlBase, className)}
        onChange={(e) => { setLen(e.target.value.length); onChange?.(e); }} {...rest} />
      {limit !== undefined && (
        <p id={`${id}-count`} aria-live="polite" className={cn('text-right text-xs', over ? 'text-sev-high' : 'text-muted')}>{count}/{limit}</p>
      )}
    </Field>
  );
}
