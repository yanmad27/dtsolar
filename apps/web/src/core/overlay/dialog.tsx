'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '../cn';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export interface KeyLike { key: string; shiftKey?: boolean; preventDefault: () => void }
/** Pure key policy for dialogs: Escape closes; Tab wraps inside `focusables`. Returns the element to focus, if any. */
export function dialogKey<T>(e: KeyLike, focusables: T[], active: T | null, onClose: () => void): T | undefined {
  if (e.key === 'Escape') { e.preventDefault(); onClose(); return undefined; }
  if (e.key !== 'Tab' || focusables.length === 0) return undefined;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey && (active === first || active === null)) { e.preventDefault(); return last; }
  if (!e.shiftKey && active === last) { e.preventDefault(); return first; }
  return undefined;
}

interface DialogProps { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; panelClass: string; wrapClass: string }

function Dialog({ open, onClose, title, children, footer, panelClass, wrapClass }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const node = ref.current;
    (node?.querySelector<HTMLElement>(FOCUSABLE) ?? node)?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = overflow; prev?.focus?.(); };
  }, [open]);
  if (!open || !mounted) return null;
  const onKeyDown = (e: React.KeyboardEvent) => {
    const list = Array.from(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    const next = dialogKey(e, list, document.activeElement as HTMLElement | null, onClose);
    next?.focus();
  };
  return createPortal(
    <div className={cn('fixed inset-0 z-50 flex bg-slate-900/40', wrapClass)} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={onKeyDown} className={cn('flex max-h-full flex-col bg-surface shadow-pop outline-none', panelClass)}>
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 id={titleId} className="text-base font-semibold">{title}</h2>
          <button type="button" aria-label="Đóng" onClick={onClose} className="rounded p-1 text-muted hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export interface OverlayProps { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }

/** Centered modal: role=dialog, aria-modal, focus trap, Escape / backdrop click closes, focus restored on close. */
export function Modal(p: OverlayProps) {
  return <Dialog {...p} wrapClass="items-center justify-center p-4" panelClass="w-full max-w-lg rounded-card" />;
}
/** Right-hand drawer with the same dialog behaviour as Modal. */
export function Drawer(p: OverlayProps) {
  return <Dialog {...p} wrapClass="justify-end" panelClass="h-full w-full max-w-md" />;
}
