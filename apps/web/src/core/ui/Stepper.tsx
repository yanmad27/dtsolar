import { Check } from 'lucide-react';
import { cn } from '../cn';

export type StepState = 'done' | 'current' | 'todo';
export interface Step { label: string; state: StepState; /** Preformatted timestamp; omitted/empty → "—". */ at?: string | null }

const stateText: Record<StepState, string> = { done: 'Đã hoàn thành', current: 'Đang thực hiện', todo: 'Chưa thực hiện' };

/** Horizontal progress: done = green check, current = green ring with centre dot, todo = empty circle; timestamp under each label. */
export function Stepper({ steps, className, density }: { steps: Step[]; className?: string; /** `compact` (#140, design 05 drawer): 24px circles, 11px nowrap labels, 10px nowrap timestamps, so 4 steps fit ~300px. Default unchanged. */ density?: 'comfortable' | 'compact' }) {
  const compact = density === 'compact';
  return (
    <ol role="list" className={cn('m-0 flex list-none items-start p-0', className)}>
      {steps.map((s, i) => (
        <li key={s.label} className="relative flex flex-1 flex-col items-center text-center" aria-current={s.state === 'current' ? 'step' : undefined} data-state={s.state}>
          {i > 0 && <span className={cn('absolute right-1/2 h-0.5 w-full', compact ? 'top-3' : 'top-3.5', steps[i - 1].state === 'done' ? 'bg-brand-600' : 'bg-line')} aria-hidden="true" />}
          <span aria-hidden="true" className={cn('relative z-10 flex items-center justify-center rounded-full border-2', compact ? 'h-6 w-6' : 'h-7 w-7',
            s.state === 'done' && 'border-brand-600 bg-brand-600 text-white',
            s.state === 'current' && 'border-brand-600 bg-white',
            s.state === 'todo' && 'border-line bg-white')}>
            {s.state === 'done' && <Check className={compact ? 'h-3.5 w-3.5' : 'h-4 w-4'} />}
            {s.state === 'current' && <span className="h-2.5 w-2.5 rounded-full bg-brand-600" />}
          </span>
          <span className={cn(compact ? 'mt-1 whitespace-nowrap text-[11px] leading-4' : 'mt-1.5 text-xs', s.state === 'todo' ? 'text-muted' : 'font-semibold text-ink')}>
            {s.label}<span className="sr-only">: {stateText[s.state]}</span>
          </span>
          <span className={cn(compact ? 'whitespace-nowrap text-[10px] leading-4' : 'text-xs', 'text-muted')}>{s.at || '—'}</span>
        </li>
      ))}
    </ol>
  );
}
