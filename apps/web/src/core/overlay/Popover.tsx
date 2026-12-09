'use client';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react';
import { cn } from '../cn';

export interface PopoverTriggerProps {
  ref: Ref<HTMLButtonElement>;
  onClick: () => void;
  'aria-haspopup': 'dialog' | 'menu';
  'aria-expanded': boolean;
  'aria-controls': string | undefined;
}

export interface PopoverProps {
  /** Render the trigger; spread the given props onto a `<button>`. */
  trigger: (p: PopoverTriggerProps) => ReactNode;
  children: ReactNode | ((close: () => void) => ReactNode);
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  align?: 'start' | 'end';
  /** ARIA role of the panel; `menu` is used by Menu. */
  role?: 'dialog' | 'menu';
  label?: string;
  className?: string;
  panelClassName?: string;
  /** Called after the panel mounts (Menu focuses its first item here). */
  onOpened?: (panel: HTMLDivElement) => void;
  onPanelKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>, close: () => void) => void;
}

/** Anchored, non-modal popover. Escape / outside press close it and focus returns to the trigger. Controlled (`open`) or uncontrolled. */
export function Popover({ trigger, children, open: openProp, defaultOpen = false, onOpenChange, align = 'start', role = 'dialog', label, className, panelClassName, onOpened, onPanelKeyDown }: PopoverProps) {
  const [inner, setInner] = useState(defaultOpen);
  const open = openProp ?? inner;
  const id = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const set = useCallback((v: boolean) => { setInner(v); onOpenChange?.(v); }, [onOpenChange]);
  const close = useCallback((restoreFocus = true) => { set(false); if (restoreFocus) btn.current?.focus(); }, [set]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent | TouchEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) set(false); };
    document.addEventListener('mousedown', down);
    document.addEventListener('touchstart', down);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('touchstart', down); };
  }, [open, set]);

  useEffect(() => {
    if (open && panel.current) onOpened?.(panel.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (open) onPanelKeyDown?.(e, () => close());
  };

  return (
    <div ref={wrap} className={cn('relative inline-block', className)} onKeyDown={onKeyDown}>
      {trigger({ ref: btn, onClick: () => set(!open), 'aria-haspopup': role, 'aria-expanded': open, 'aria-controls': open ? id : undefined })}
      {open && (
        <div ref={panel} id={id} role={role} aria-label={label} tabIndex={-1}
          className={cn('absolute top-full z-40 mt-1 min-w-[10rem] rounded-card border border-line bg-surface shadow-pop outline-none', align === 'end' ? 'right-0' : 'left-0', panelClassName)}>
          {typeof children === 'function' ? children(() => close()) : children}
        </div>
      )}
    </div>
  );
}
