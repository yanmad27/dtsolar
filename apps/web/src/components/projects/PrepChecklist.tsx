import { Check } from 'lucide-react';
import { cn } from '@/core';

export interface PrepItem { id: string; label: string; checked: boolean; /** Ticked by hand (not derived). */ manual?: boolean }

/** "Thông tin cần chuẩn bị": design 01 look (filled green box when done, no strike-through). Items are derived by the caller; `onToggle` makes an item tickable by hand. */
export function PrepChecklist({ items, onToggle }: { items: PrepItem[]; onToggle?: (id: string) => void }) {
  const done = items.filter((i) => i.checked).length;
  return (
    <ul role="group" aria-label={`Thông tin cần chuẩn bị (${done}/${items.length})`} className="flex flex-col gap-3">
      {items.map((it) => {
        const tickable = !!onToggle && !!it.manual;
        return (
          <li key={it.id} className="flex items-start gap-3">
            <button type="button" role="checkbox" aria-checked={it.checked} aria-label={it.label} disabled={!tickable} onClick={() => onToggle?.(it.id)}
              className={cn('mt-0.5 flex size-5 shrink-0 items-center justify-center rounded border-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-1',
                it.checked ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white', tickable ? 'cursor-pointer' : 'cursor-default')}>
              {it.checked && <Check size={14} strokeWidth={3} aria-hidden />}
            </button>
            <span className="text-[15px] leading-[23px] text-ink">{it.label}</span>
          </li>
        );
      })}
    </ul>
  );
}
