import { useState, type ReactNode, type TextareaHTMLAttributes } from 'react';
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
  /** Icon inside the field, top-left. */
  leadingIcon?: ReactNode;
  /** With `limit`: render the counter inside the field, bottom-right, instead of below it. */
  counterInField?: boolean;
}

export function Textarea({ id, label, error, hint, required, className, rows = 3, limit, leadingIcon, counterInField, onChange, ...rest }: TextareaProps) {
  const [len, setLen] = useState(String(rest.value ?? rest.defaultValue ?? '').length);
  const count = rest.value !== undefined ? String(rest.value).length : len;
  const over = limit !== undefined && count > limit;
  const invalid = !!error || over;
  const described = [error || hint ? `${id}-msg` : '', limit !== undefined ? `${id}-count` : ''].filter(Boolean).join(' ') || undefined;
  const wrap = !!leadingIcon || (!!counterInField && limit !== undefined);
  const field = (
    <textarea id={id} rows={rows} required={required} aria-invalid={invalid ? true : undefined} aria-describedby={described} className={cn(controlBase, wrap && 'block', !!leadingIcon && 'pl-9', wrap && limit !== undefined && counterInField && 'pb-6', className)}
      onChange={(e) => { setLen(e.target.value.length); onChange?.(e); }} {...rest} />
  );
  return (
    <Field id={id} label={label} required={required} error={error} hint={hint}>
      {wrap ? (
        <div className="relative">
          {leadingIcon && <span className="pointer-events-none absolute left-3 top-3 text-muted [&>svg]:size-4" aria-hidden="true">{leadingIcon}</span>}
          {field}
          {limit !== undefined && counterInField && (
            <p id={`${id}-count`} aria-live="polite" className={cn('pointer-events-none absolute bottom-2 right-3 text-xs', over ? 'text-sev-high' : 'text-muted')}>{count} / {limit}</p>
          )}
        </div>
      ) : field}
      {limit !== undefined && !counterInField && (
        <p id={`${id}-count`} aria-live="polite" className={cn('text-right text-xs', over ? 'text-sev-high' : 'text-muted')}>{count}/{limit}</p>
      )}
    </Field>
  );
}
