'use client';
import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../cn';
import { focusRing } from './styles';

export interface TabItem { id: string; label: ReactNode }

/** Controlled tablist with roving tabindex and arrow/Home/End keys. Render the panel yourself with role="tabpanel" aria-labelledby={`tab-${id}`}. */
export function Tabs({ items, value, onChange, label = 'Tab' }: { items: TabItem[]; value: string; onChange: (id: string) => void; label?: string }) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const n = items.length;
    const next = e.key === 'ArrowRight' ? (i + 1) % n : e.key === 'ArrowLeft' ? (i - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    onChange(items[next].id);
    refs.current[next]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 border-b border-line">
      {items.map((t, i) => {
        const active = t.id === value;
        return (
          <button
            key={t.id}
            ref={(el) => { refs.current[i] = el; }}
            id={`tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => onKey(e, i)}
            className={cn('-mb-px border-b-2 px-4 py-2 text-sm font-medium', focusRing, active ? 'border-brand-600 text-brand-700' : 'border-transparent text-muted hover:text-ink')}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}
