import type { ReactNode } from 'react';
import { cn } from '../cn';

export interface FieldProps {
  id: string;
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}

/** Label + control + hint/error wrapper. The control must use `id`, and `${id}-msg` for aria-describedby. */
export function Field({ id, label, required, error, hint, className, children }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={id} className="text-[length:var(--text-label)] font-medium text-ink">
        {label}
        {required && <span className="text-sev-high" aria-hidden="true"> *</span>}
      </label>
      {children}
      {(error || hint) && (
        <p id={`${id}-msg`} role={error ? 'alert' : undefined} className={cn('text-xs', error ? 'text-sev-high' : 'text-muted')}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}
