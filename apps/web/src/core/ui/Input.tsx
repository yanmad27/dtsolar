import type { InputHTMLAttributes, ReactNode } from 'react';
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
  return (
    <Field id={id} label={label} required={required} error={error} hint={hint}>
      <div className="relative">
        {leadingIcon && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted [&>svg]:h-4 [&>svg]:w-4" aria-hidden="true">{leadingIcon}</span>}
        <input id={id} required={required} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${id}-msg` : undefined} className={cn(controlBase, 'h-10', leadingIcon ? 'pl-9' : undefined, className)} {...rest} />
      </div>
    </Field>
  );
}
