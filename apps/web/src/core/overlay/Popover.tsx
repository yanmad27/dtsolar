'use client';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../cn';
import { tabbables } from './dialog';

export interface PopoverTriggerProps {
  ref: Ref<HTMLButtonElement>;
  id: string;
  onClick: () => void;
  'aria-haspopup': 'dialog' | 'menu';
  'aria-expanded': boolean;
  'aria-controls': string | undefined;
}

export interface Box { top: number; left: number; width: number; height: number }
export interface Placement { top: number; left: number; side: 'bottom' | 'top' }

/** Pure viewport-aware placement: below the anchor, flipped above when there is more room there; horizontally aligned then clamped inside the viewport. */
export function computePlacement(anchor: Box, panel: { width: number; height: number }, viewport: { width: number; height: number }, align: 'start' | 'end', gap = 4, margin = 8): Placement {
  const below = viewport.height - (anchor.top + anchor.height) - margin;
  const above = anchor.top - margin;
  const side = panel.height + gap > below && above > below ? 'top' : 'bottom';
  const top = side === 'bottom' ? anchor.top + anchor.height + gap : anchor.top - panel.height - gap;
  const rawLeft = align === 'end' ? anchor.left + anchor.width - panel.width : anchor.left;
  const left = Math.max(margin, Math.min(rawLeft, viewport.width - panel.width - margin));
  return { top: Math.max(margin, top), left, side };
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
  /** Accessible name. When omitted the panel is labelled by its trigger. */
  label?: string;
  /** Where focus goes on open: first tabbable (default), the panel itself, or nowhere (caller manages it). */
  initialFocus?: 'first' | 'panel' | 'none';
  className?: string;
  panelClassName?: string;
  /** Called after the panel is positioned and mounted (Menu focuses its first item here). */
  onOpened?: (panel: HTMLDivElement) => void;
  /** Return `true` to let the event continue to ancestors (Menu does this on Tab after closing, so an enclosing dialog trap handles it from the trigger). */
  onPanelKeyDown?: (e: React.KeyboardEvent<HTMLDivElement>, close: () => void) => boolean | void;
}

/**
 * Anchored, non-modal popover rendered in a portal on `document.body` (so it escapes overflow clipping and dialog footers),
 * positioned with `position: fixed`, flipped/shifted to fit the viewport and repositioned on scroll/resize.
 * Escape / outside press close it and focus returns to the trigger. Key events inside the panel never bubble to an
 * enclosing Modal/Drawer focus trap (React bubbles through portals), so a popover opened from a drawer stays operable.
 */
export function Popover({ trigger, children, open: openProp, defaultOpen = false, onOpenChange, align = 'start', role = 'dialog', label, initialFocus = 'first', className, panelClassName, onOpened, onPanelKeyDown }: PopoverProps) {
  const [inner, setInner] = useState(defaultOpen);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const open = openProp ?? inner;
  const uid = useId();
  const panelId = `${uid}-panel`;
  const triggerId = `${uid}-trigger`;
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const cb = useRef({ onOpened });
  cb.current = { onOpened };
  const set = useCallback((v: boolean) => { setInner(v); onOpenChange?.(v); }, [onOpenChange]);
  const close = useCallback((restoreFocus = true) => { set(false); if (restoreFocus) btn.current?.focus(); }, [set]);
  const show = open && mounted;

  useEffect(() => {
    if (!show) return;
    const down = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (!wrap.current?.contains(t) && !panel.current?.contains(t)) set(false);
    };
    document.addEventListener('mousedown', down);
    document.addEventListener('touchstart', down);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('touchstart', down); };
  }, [show, set]);

  useLayoutEffect(() => {
    if (!show) return;
    const place = () => {
      const a = btn.current?.getBoundingClientRect();
      const el = panel.current;
      if (!a || !el) return;
      const p = el.getBoundingClientRect();
      const r = computePlacement({ top: a.top, left: a.left, width: a.width, height: a.height }, { width: p.width, height: p.height }, { width: window.innerWidth, height: window.innerHeight }, align);
      el.style.top = `${r.top}px`;
      el.style.left = `${r.left}px`;
      el.style.visibility = 'visible';
      el.dataset.side = r.side;
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [show, align]);

  useEffect(() => {
    const el = panel.current;
    if (!show || !el) return;
    if (initialFocus === 'first') (tabbables(el)[0] ?? el).focus({ preventScroll: true });
    else if (initialFocus === 'panel') el.focus({ preventScroll: true });
    cb.current.onOpened?.(el);
  }, [show, initialFocus]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Keep keys inside the popover: an enclosing dialog's focus trap must not see them.
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); return; }
    if (onPanelKeyDown?.(e, () => close())) return;
    if (e.key === 'Tab' && panel.current) {
      // Boundary navigation: leaving the panel closes it and hands focus back to the trigger, so an enclosing dialog trap takes over from there.
      const list = tabbables(panel.current);
      const active = document.activeElement as HTMLElement | null;
      const idx = active ? list.indexOf(active) : -1;
      if (list.length === 0 || (e.shiftKey ? idx <= 0 : idx === list.length - 1 || idx < 0)) { close(); return; }
    }
    e.stopPropagation();
  };

  return (
    <div ref={wrap} className={cn('relative inline-block', className)}
      onKeyDown={(e) => { if (e.key === 'Escape' && show) { e.stopPropagation(); e.preventDefault(); close(); } }}>
      {trigger({ ref: btn, id: triggerId, onClick: () => set(!open), 'aria-haspopup': role, 'aria-expanded': open, 'aria-controls': show ? panelId : undefined })}
      {show && createPortal(
        <div ref={panel} id={panelId} role={role} aria-label={label} aria-labelledby={label ? undefined : triggerId} tabIndex={-1} onKeyDown={onKeyDown}
          style={{ position: 'fixed', top: 0, left: 0, visibility: 'hidden' }}
          className={cn('z-[60] min-w-[10rem] rounded-card border border-line bg-surface shadow-pop outline-none', panelClassName)}>
          {typeof children === 'function' ? children(() => close()) : children}
        </div>,
        document.body,
      )}
    </div>
  );
}
