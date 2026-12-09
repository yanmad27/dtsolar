import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../cn';

/** Non-modal detail panel docked beside a list (e.g. selected row). Render conditionally; `onClose` shows a close button. */
export function SidePanel({ title, subtitle, actions, onClose, children, className }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; onClose?: () => void; children: ReactNode; className?: string }) {
  return (
    <aside aria-label="Chi tiết" className={cn('flex flex-col rounded-card border border-line bg-surface shadow-card', className)}>
      <header className="flex items-start justify-between gap-2 border-b border-line p-4">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold">{title}</h2>
          {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-1">
          {actions}
          {onClose && (
            <button type="button" aria-label="Đóng chi tiết" onClick={onClose} className="rounded p-1 text-muted hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </header>
      <div className="p-4">{children}</div>
    </aside>
  );
}

/** Label/value row for use inside SidePanel. */
export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 border-b border-line/60 py-2 text-sm last:border-0">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right font-medium text-ink">{children}</dd>
    </div>
  );
}
