import type { InputHTMLAttributes } from 'react';
import { cn } from '../cn';
import { focusRing } from './styles';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'type'> {
  id: string;
  label: string;
}

export function Checkbox({ id, label, className, disabled, ...rest }: CheckboxProps) {
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <input id={id} type="checkbox" disabled={disabled} className={cn('size-4 rounded border-line accent-brand-600 disabled:cursor-not-allowed', focusRing)} {...rest} />
      <label htmlFor={id} className={cn('text-sm text-ink', disabled && 'text-muted')}>{label}</label>
    </div>
  );
}
