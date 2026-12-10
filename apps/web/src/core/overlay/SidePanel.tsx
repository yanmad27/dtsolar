import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../cn';

/** Non-modal detail panel docked beside a list (e.g. selected row). Render conditionally; `onClose` shows a close button. */
export function SidePanel({ title, subtitle, chips, actions, footer, onClose, children, className, dividerInset }: { title: ReactNode; subtitle?: ReactNode; /** Badges/chips shown under the title. */ chips?: ReactNode; actions?: ReactNode; /** Sticky footer, outside the scroll body. */ footer?: ReactNode; onClose?: () => void; children: ReactNode; className?: string; /** Opt-in: draw the header/footer section dividers inset by this many px from both panel edges (design 04 detail panel uses 16). Omitted = full-width borders (default). */ dividerInset?: number }) {
  const inset = typeof dividerInset === 'number' && Number.isFinite(dividerInset) && dividerInset > 0;
  const margin = inset ? `min(${dividerInset}px, 50%)` : undefined; // capped at half the panel per side so the rule never overflows
  const rule = (): ReactNode => <div role="presentation" data-testid="sidepanel-divider" className="h-px shrink-0 bg-line/60" style={{ marginLeft: margin, marginRight: margin }} />;
  return (
    <aside aria-label="Chi tiết" className={cn('flex flex-col rounded-card border border-line bg-surface shadow-card', className)}>
      <header className={cn('flex items-start justify-between gap-2 p-4', !inset && 'border-b border-line')}>
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold">{title}</h2>
          {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
          {chips && <div className="mt-2 flex flex-wrap items-center gap-1.5">{chips}</div>}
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
      {inset && rule()}
      <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      {footer && inset && rule()}
      {footer && <footer className={cn('flex justify-end gap-2 px-4 py-3', !inset && 'border-t border-line')}>{footer}</footer>}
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
