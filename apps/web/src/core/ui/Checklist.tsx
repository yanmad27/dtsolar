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
  /** Checkbox side px (default 16). Design 05 measures 18. */
  boxSize?: number;
  /** Mute checked labels (default `true`, unchanged); `false` keeps them dark as in design 05. */
  muteDone?: boolean;
  /** `strong` = design 05 title: 16 px bold with a dark, regular-weight count. Default `default` (unchanged). */
  titleStyle?: 'default' | 'strong';
  className?: string;
}

/** `done/total` progress, e.g. `3/5`. */
export const checklistProgress = (items: ChecklistItem[]) => `${items.filter((i) => i.checked).length}/${items.length}`;

export function Checklist({ title, items, onChange, readOnly, strikeDone = true, boxSize, muteDone = true, titleStyle = 'default', className }: ChecklistProps) {
  const uid = useId();
  const progress = checklistProgress(items);
  return (
    <div role="group" aria-label={title ? `${title} (${progress})` : `Danh sách (${progress})`} className={className}>
      {title && <div className={cn('mb-2 text-ink', titleStyle === 'strong' ? 'text-base font-bold' : 'text-sm font-semibold')}>{title} <span className={cn('font-normal', titleStyle === 'strong' ? 'ml-1' : 'text-muted')}>({progress})</span></div>}
      <ul className="flex flex-col gap-2">
        {items.map((it) => {
          const id = `${uid}-${it.id}`;
          return (
            <li key={it.id} className="flex items-center gap-2">
              <input id={id} type="checkbox" checked={it.checked} disabled={it.disabled || readOnly}
                className={cn('rounded border-line accent-brand-600 disabled:cursor-not-allowed', boxSize ? '' : 'size-4', focusRing)} style={boxSize ? { width: boxSize, height: boxSize } : undefined}
                onChange={(e) => onChange?.(it.id, e.target.checked, items.map((x) => (x.id === it.id ? { ...x, checked: e.target.checked } : x)))} />
              <label htmlFor={id} className={cn('text-sm', it.checked && muteDone ? cn('text-muted', strikeDone && 'line-through') : it.checked && strikeDone ? 'text-ink line-through' : 'text-ink')}>{it.label}</label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
