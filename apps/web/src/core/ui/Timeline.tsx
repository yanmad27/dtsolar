import type { ReactNode } from 'react';
import { cn } from '../cn';
import type { Tone } from '../status';

export interface TimelineItem { id?: string; /** Preformatted, e.g. "09/12/2026" */ date: string; time?: string; tone?: Tone; title: ReactNode; body?: ReactNode }

const dot: Record<Tone, string> = { neutral: 'bg-slate-400', success: 'bg-brand-600', info: 'bg-sev-low', warning: 'bg-sev-medium', danger: 'bg-sev-high' };
const ring: Record<Tone, string> = { neutral: 'border-slate-400', success: 'border-brand-600', info: 'border-sev-low', warning: 'border-sev-medium', danger: 'border-sev-high' };
const box: Record<Tone, string> = { neutral: 'bg-slate-50 border-line', success: 'bg-brand-50 border-brand-100', info: 'bg-blue-50 border-sev-low-bg', warning: 'bg-orange-50 border-sev-medium-bg', danger: 'bg-red-50 border-sev-high-bg' };

/** Vertical history: date+time on the left, coloured dot on the rail, tinted card on the right. */
export function Timeline({ items, className, ringDots }: { items: TimelineItem[]; className?: string; /** Hollow dots with a coloured ring (design 06). */ ringDots?: boolean }) {
  return (
    <ol role="list" className={cn('m-0 list-none p-0', className)}>
      {items.map((it, i) => {
        const tone = it.tone ?? 'neutral';
        return (
          <li key={it.id ?? i} className="flex gap-3">
            <div className="w-20 shrink-0 pt-2 text-right text-xs text-muted">
              <div className="font-medium text-ink">{it.date}</div>
              {it.time && <div>{it.time}</div>}
            </div>
            <div className="relative flex w-3 shrink-0 justify-center" aria-hidden="true">
              <span data-ring={ringDots ? 'true' : undefined} className={cn('z-10 mt-3 h-3 w-3 rounded-full', ringDots ? cn('border-2 bg-white', ring[tone]) : cn('ring-2 ring-white', dot[tone]))} />
              {i < items.length - 1 && <span className="absolute bottom-0 top-6 w-px bg-line" />}
            </div>
            <div className={cn('mb-3 min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm', box[tone])}>
              <p className="font-semibold text-ink">{it.title}</p>
              {it.body && <div className="mt-0.5 text-muted">{it.body}</div>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
