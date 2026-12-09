import type { InputHTMLAttributes } from 'react';
import { cn } from '../cn';
import { Field } from './Field';
import { controlBase } from './styles';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  id: string;
  label: string;
  error?: string;
  hint?: string;
}

export function Input({ id, label, error, hint, required, className, ...rest }: InputProps) {
  return (
    <Field id={id} label={label} required={required} error={error} hint={hint}>
      <input id={id} required={required} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${id}-msg` : undefined} className={cn(controlBase, className)} {...rest} />
    </Field>
  );
}
