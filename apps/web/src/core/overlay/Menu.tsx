'use client';
import { useRef, type ReactNode } from 'react';
import { MoreVertical, ChevronDown } from 'lucide-react';
import { cn } from '../cn';
import { Popover, type PopoverTriggerProps } from './Popover';

export interface MenuItem { key?: string; label: string; icon?: ReactNode; onSelect: () => void; disabled?: boolean; danger?: boolean }

export interface MenuProps {
  items: MenuItem[];
  /** Accessible name of the menu (and of the default kebab trigger). */
  label?: string;
  align?: 'start' | 'end';
  /** Custom trigger; defaults to a kebab (⋮) icon button. */
  trigger?: (p: PopoverTriggerProps) => ReactNode;
  className?: string;
}

const itemsOf = (panel: HTMLElement) => Array.from(panel.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])'));

/** Keyboard-accessible dropdown menu (WAI-ARIA menu button): Arrow/Home/End move, Enter/Space select, Escape/Tab close. */
export function Menu({ items, label = 'Thao tác', align = 'end', trigger, className }: MenuProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const defaultTrigger = (p: PopoverTriggerProps) => (
    <button type="button" {...p} aria-label={label} className="rounded p-1 text-muted hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
      <MoreVertical className="h-4 w-4" aria-hidden="true" />
    </button>
  );
  const move = (e: React.KeyboardEvent<HTMLDivElement>, close: () => void) => {
    const list = itemsOf(e.currentTarget);
    const i = list.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => { e.preventDefault(); list[(n + list.length) % list.length]?.focus(); };
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i < 0 ? -1 : i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(-1);
    else if (e.key === 'Tab') { close(); return true; }
    else if (e.key.length === 1 && /\S/.test(e.key)) {
      const k = e.key.toLowerCase();
      const hit = [...list.slice(i + 1), ...list.slice(0, i + 1)].find((n) => n.textContent?.trim().toLowerCase().startsWith(k));
      hit?.focus();
    }
  };
  return (
    <Popover role="menu" label={label} initialFocus="none" align={align} className={className} trigger={trigger ?? defaultTrigger}
      onOpened={(p) => { panelRef.current = p; (itemsOf(p)[0] ?? p).focus(); }} onPanelKeyDown={move}>
      {(close) => (
        <div className="py-1">
          {items.map((it, i) => (
            <div key={it.key ?? `${it.label}-${i}`} role="menuitem" tabIndex={-1} aria-disabled={it.disabled || undefined}
              onClick={() => { if (it.disabled) return; close(); it.onSelect(); }}
              onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !it.disabled) { e.preventDefault(); close(); it.onSelect(); } }}
              className={cn('flex cursor-pointer items-center gap-2 px-3 py-2 text-sm outline-none focus:bg-slate-100 hover:bg-slate-100', it.danger && 'text-red-600', it.disabled && 'cursor-not-allowed opacity-50')}>
              {it.icon}{it.label}
            </div>
          ))}
        </div>
      )}
    </Popover>
  );
}

export interface SplitButtonProps {
  label: string;
  onClick: () => void;
  items: MenuItem[];
  disabled?: boolean;
  /** Accessible name for the chevron toggle. */
  menuLabel?: string;
  className?: string;
}

/** Primary action + chevron that opens a Menu of alternatives. */
export function SplitButton({ label, onClick, items, disabled, menuLabel = 'Thêm tùy chọn', className }: SplitButtonProps) {
  const base = 'inline-flex h-9 items-center bg-brand-600 px-3 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-1';
  return (
    <div className={cn('inline-flex', className)}>
      <button type="button" onClick={onClick} disabled={disabled} className={cn(base, 'rounded-l-md')}>{label}</button>
      <Menu items={items} label={menuLabel}
        trigger={(p) => (
          <button type="button" {...p} disabled={disabled} aria-label={menuLabel} className={cn(base, 'rounded-r-md border-l border-white/30 px-2')}>
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
        )} />
    </div>
  );
}
