import { Check } from 'lucide-react';
import { cn } from '../cn';

export type StepState = 'done' | 'current' | 'todo';
export interface Step { label: string; state: StepState; /** Preformatted timestamp; omitted/empty → "—". */ at?: string | null }

/** Horizontal progress: done = green check, current = green ring, todo = grey; timestamp under each label. */
export function Stepper({ steps, className }: { steps: Step[]; className?: string }) {
  return (
    <ol className={cn('m-0 flex list-none items-start p-0', className)}>
      {steps.map((s, i) => (
        <li key={s.label} className="relative flex flex-1 flex-col items-center text-center" aria-current={s.state === 'current' ? 'step' : undefined} data-state={s.state}>
          {i > 0 && <span className={cn('absolute right-1/2 top-3.5 h-0.5 w-full', steps[i - 1].state === 'done' ? 'bg-brand-600' : 'bg-line')} aria-hidden="true" />}
          <span className={cn('relative z-10 flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-semibold',
            s.state === 'done' && 'border-brand-600 bg-brand-600 text-white',
            s.state === 'current' && 'border-brand-600 bg-white text-brand-700 ring-4 ring-brand-100',
            s.state === 'todo' && 'border-line bg-white text-muted')}>
            {s.state === 'done' ? <Check className="h-4 w-4" aria-hidden="true" /> : i + 1}
          </span>
          <span className={cn('mt-1.5 text-xs', s.state === 'todo' ? 'text-muted' : 'font-semibold text-ink')}>{s.label}</span>
          <span className="text-xs text-muted">{s.at || '—'}</span>
        </li>
      ))}
    </ol>
  );
}
