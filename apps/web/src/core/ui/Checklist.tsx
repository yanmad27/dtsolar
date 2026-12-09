'use client';
import { useId } from 'react';
import { cn } from '../cn';
import { focusRing } from './styles';

export interface ChecklistItem { id: string; label: string; checked: boolean; disabled?: boolean }

export interface ChecklistProps {
  /** Group name, shown with the progress count: `Checklist công việc (3/5)`. */
  title?: string;
  items: ChecklistItem[];
  /** Called with the toggled id, its new state and the full next list. */
  onChange?: (id: string, checked: boolean, next: ChecklistItem[]) => void;
  readOnly?: boolean;
  /** Strike through done items. Default `true` (unchanged); design 05 shows done items muted without strikethrough → `false`. */
  strikeDone?: boolean;
  className?: string;
}

/** `done/total` progress, e.g. `3/5`. */
export const checklistProgress = (items: ChecklistItem[]) => `${items.filter((i) => i.checked).length}/${items.length}`;

export function Checklist({ title, items, onChange, readOnly, strikeDone = true, className }: ChecklistProps) {
  const uid = useId();
  const progress = checklistProgress(items);
  return (
    <div role="group" aria-label={title ? `${title} (${progress})` : `Danh sách (${progress})`} className={className}>
      {title && <div className="mb-2 text-sm font-semibold text-ink">{title} <span className="font-normal text-muted">({progress})</span></div>}
      <ul className="flex flex-col gap-2">
        {items.map((it) => {
          const id = `${uid}-${it.id}`;
          return (
            <li key={it.id} className="flex items-center gap-2">
              <input id={id} type="checkbox" checked={it.checked} disabled={it.disabled || readOnly}
                className={cn('size-4 rounded border-line accent-brand-600 disabled:cursor-not-allowed', focusRing)}
                onChange={(e) => onChange?.(it.id, e.target.checked, items.map((x) => (x.id === it.id ? { ...x, checked: e.target.checked } : x)))} />
              <label htmlFor={id} className={cn('text-sm', it.checked ? cn('text-muted', strikeDone && 'line-through') : 'text-ink')}>{it.label}</label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
