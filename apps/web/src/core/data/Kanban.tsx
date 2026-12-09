import type { KeyboardEvent, ReactNode, UIEvent } from 'react';
import { cn } from '../cn';
import { formatNumber } from '../format';
import { Button } from '../ui/Button';
import { LoadingSkeleton } from '../feedback/states';

export type KanbanTone = 'neutral' | 'info' | 'warning' | 'success';

export interface KanbanColumn<T> {
  id: string;
  title: string;
  icon?: ReactNode;
  tone?: KanbanTone;
  /** Column total from the server (not derived from loaded `items`). */
  count: number;
  /** Cards loaded so far for this column. */
  items: T[];
  /** More cards can be fetched for this column. */
  hasMore?: boolean;
  /** First load of this column. */
  loading?: boolean;
  /** Next page is being fetched. */
  loadingMore?: boolean;
}

export interface KanbanProps<T> {
  columns: Array<KanbanColumn<T>>;
  cardKey: (item: T) => string;
  renderCard: (item: T, state: { selected: boolean; columnId: string }) => ReactNode;
  selectedId?: string | null;
  onSelect?: (item: T, columnId: string) => void;
  /** Called by the "Tải thêm" button and when a column list is scrolled near its end. */
  onLoadMore?: (columnId: string) => void;
  /** Accessible name for a card (the card content is not used as the name). */
  cardLabel?: (item: T) => string;
  emptyText?: string;
  className?: string;
}

const TONES: Record<KanbanTone, { head: string; pill: string }> = {
  neutral: { head: 'bg-slate-100 text-ink', pill: 'bg-slate-200 text-ink' },
  info: { head: 'bg-sev-low-bg text-sev-low', pill: 'bg-sev-low/20 text-sev-low' },
  warning: { head: 'bg-sev-medium-bg text-sev-medium', pill: 'bg-sev-medium/20 text-sev-medium' },
  success: { head: 'bg-brand-100 text-brand-700', pill: 'bg-brand-500/20 text-brand-700' },
};

/** Distance from the bottom (px) at which a scrolled column asks for more. */
const NEAR_END = 48;

/**
 * Generic kanban board: columns scroll independently (about 3 cards tall), cards come from `renderCard`.
 * No drag-and-drop; status changes happen elsewhere. Cards are keyboard-selectable (Enter / Space).
 */
export function Kanban<T>({ columns, cardKey, renderCard, selectedId, onSelect, onLoadMore, cardLabel, emptyText = 'Không có mục nào', className }: KanbanProps<T>) {
  return (
    <div className={cn('grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4', className)}>
      {columns.map((col) => {
        const tone = TONES[col.tone ?? 'neutral'];
        const headId = `kanban-${col.id}-title`;
        const onScroll = (e: UIEvent<HTMLUListElement>) => {
          const el = e.currentTarget;
          if (col.hasMore && !col.loadingMore && onLoadMore && el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_END) onLoadMore(col.id);
        };
        return (
          <section key={col.id} aria-labelledby={headId} className="flex min-w-0 flex-col rounded-card bg-page">
            <header className={cn('flex items-center justify-between gap-2 rounded-t-card px-3 py-2.5', tone.head)}>
              <h3 id={headId} className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                {col.icon && <span aria-hidden="true" className="shrink-0">{col.icon}</span>}
                <span className="truncate">{col.title}</span>
              </h3>
              <span className={cn('rounded-full px-2 py-0.5 text-xs font-semibold', tone.pill)} aria-label={`${formatNumber(col.count)} mục`}>{formatNumber(col.count)}</span>
            </header>
            {col.loading ? (
              <div className="p-3"><LoadingSkeleton lines={4} /></div>
            ) : col.items.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-muted">{emptyText}</p>
            ) : (
              <ul className="max-h-[28rem] space-y-3 overflow-y-auto p-3" onScroll={onScroll}>
                {col.items.map((item) => {
                  const key = cardKey(item);
                  const selected = key === selectedId;
                  const activate = () => onSelect?.(item, col.id);
                  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
                    if (e.target !== e.currentTarget) return; // keys inside nested controls stay theirs
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(); }
                  };
                  return (
                    <li key={key}>
                      <div
                        role="button"
                        tabIndex={0}
                        aria-pressed={selected}
                        aria-label={cardLabel?.(item)}
                        onClick={activate}
                        onKeyDown={onKey}
                        data-selected={selected || undefined}
                        className={cn(
                          'cursor-pointer rounded-card border shadow-card outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
                          selected ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600' : 'border-line bg-surface hover:border-brand-500',
                        )}
                      >
                        {renderCard(item, { selected, columnId: col.id })}
                      </div>
                    </li>
                  );
                })}
                {col.hasMore && onLoadMore && (
                  <li className="text-center">
                    <Button size="sm" variant="ghost" loading={col.loadingMore} onClick={() => onLoadMore(col.id)}>Tải thêm</Button>
                  </li>
                )}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
