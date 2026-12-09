import type { TextareaHTMLAttributes } from 'react';
import { cn } from '../cn';
import { Field } from './Field';
import { controlBase } from './styles';

export interface TextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  id: string;
  label: string;
  error?: string;
  hint?: string;
}

export function Textarea({ id, label, error, hint, required, className, rows = 3, ...rest }: TextareaProps) {
  return (
    <Field id={id} label={label} required={required} error={error} hint={hint}>
      <textarea id={id} rows={rows} required={required} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${id}-msg` : undefined} className={cn(controlBase, className)} {...rest} />
    </Field>
  );
}
