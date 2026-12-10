import { useEffect, useRef, type ReactNode, type UIEvent } from 'react';
import { cn } from '../cn';
import { formatNumber } from '../format';
import { Button } from '../ui/Button';
import { LoadingSkeleton } from '../feedback/states';

export type KanbanTone = 'neutral' | 'info' | 'warning' | 'success';

export interface KanbanColumn<T> {
  id: string;
  title: string;
  /** Title font size px for `prominent` headers, overriding `headerSize` for this column. */
  titleSize?: number;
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
  /** Main card content; rendered inside the card's activation button (keep it non-interactive). */
  renderCard: (item: T, state: { current: boolean; columnId: string }) => ReactNode;
  /** Optional action slot (e.g. a menu), rendered as a sibling of the activation button, bottom-right. */
  renderActions?: (item: T, columnId: string) => ReactNode;
  /** Id of the card whose detail is open. */
  selectedId?: string | null;
  onSelect?: (item: T, columnId: string) => void;
  /** Called by the "Tải thêm" button and when a column list is scrolled near its end (once per page). Return the fetch promise to release the guard when it settles (also on failure). */
  onLoadMore?: (columnId: string) => void | Promise<unknown>;
  /** Accessible name of a card's activation button, e.g. `Mở phiếu BT-0001`. */
  cardLabel: (item: T) => string;
  emptyText?: string;
  /** Max height of each column's card list (CSS length). Default fits about 3 ticket-sized cards. */
  listMaxHeight?: string;
  /** `compact` = design 05 scale: `gap-2` between columns, `px-1.5` list padding so cards stay ≥ ~180px beside a drawer. Default `comfortable` (unchanged). */
  density?: 'comfortable' | 'compact';
  /** `prominent` = design 05 column headers: 16 px bold title, 20 px tone-coloured icon, tinted band, count pill text-sm. Default `default` (unchanged). */
  headerVariant?: 'default' | 'prominent';
  /** Title font size px for `prominent` headers (default 16). */
  headerSize?: number;
  /** `thin` = design 05 selected card: 1 px light-green border, white fill, no ring. Default `strong` (unchanged). */
  selectedStyle?: 'strong' | 'thin';
  className?: string;
}

const PROMINENT: Record<KanbanTone, { head: string; icon: string }> = {
  neutral: { head: 'bg-[#f2f5fb]', icon: 'text-[#556076]' },
  info: { head: 'bg-[#e9f4fe]', icon: 'text-[#1d4ed8]' },
  warning: { head: 'bg-[#fef7e8]', icon: 'text-[#ea580c]' },
  success: { head: 'bg-[#edfbec]', icon: 'text-[#16a34a]' },
};

const TONES: Record<KanbanTone, { head: string; icon: string; pill: string }> = {
  neutral: { head: 'bg-slate-100', icon: 'text-muted', pill: 'bg-slate-200 text-ink' },
  info: { head: 'bg-sev-low-bg', icon: 'text-sev-low', pill: 'bg-sev-low/20 text-sev-low' },
  warning: { head: 'bg-sev-medium-bg', icon: 'text-sev-medium', pill: 'bg-sev-medium/20 text-sev-medium' },
  success: { head: 'bg-brand-100', icon: 'text-brand-700', pill: 'bg-brand-500/20 text-brand-700' },
};

/** Distance from the bottom (px) at which a scrolled column asks for more. */
const NEAR_END = 48;

/**
 * Generic kanban board: columns scroll independently, cards come from `renderCard`. No drag-and-drop.
 * Each card has one named activation button (Enter/Space/click); `renderActions` controls are siblings,
 * so nested clicks/keys never select the card. The current card has `aria-current="true"`.
 */
export function Kanban<T>({ columns, cardKey, renderCard, renderActions, selectedId, onSelect, onLoadMore, cardLabel, emptyText = 'Không có mục nào', listMaxHeight = '36rem', density, headerVariant = 'default', headerSize = 16, selectedStyle = 'strong', className }: KanbanProps<T>) {
  // Columns with a load-more in flight (blocks repeated scroll events before the parent re-renders).
  // Promise-returning onLoadMore: released when it settles. Void: released when the item count changes or
  // `loadingMore` drops. Entries of columns that are no longer present are dropped.
  const inflight = useRef(new Map<string, { token: symbol; len: number; sawLoading: boolean; async: boolean }>());
  useEffect(() => {
    const present = new Set(columns.map((c) => c.id));
    for (const id of [...inflight.current.keys()]) if (!present.has(id)) inflight.current.delete(id);
    for (const col of columns) {
      const f = inflight.current.get(col.id);
      if (!f || f.async) continue;
      if (col.loadingMore) f.sawLoading = true;
      if (col.items.length !== f.len || (f.sawLoading && !col.loadingMore)) inflight.current.delete(col.id);
    }
  }, [columns]);
  const loadMore = (col: KanbanColumn<T>) => {
    if (!onLoadMore || col.loadingMore || inflight.current.has(col.id)) return;
    const token = Symbol(col.id);
    const entry = { token, len: col.items.length, sawLoading: false, async: false };
    inflight.current.set(col.id, entry);
    const result = onLoadMore(col.id);
    if (result && typeof (result as Promise<unknown>).then === 'function') {
      entry.async = true;
      const release = () => { if (inflight.current.get(col.id)?.token === token) inflight.current.delete(col.id); };
      (result as Promise<unknown>).then(release, release);
    }
  };

  return (
    <div className={cn('grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4', density === 'compact' ? 'gap-2' : 'gap-3', className)}>
      {columns.map((col) => {
        const tone = TONES[col.tone ?? 'neutral'];
        const big = headerVariant === 'prominent';
        const pro = PROMINENT[col.tone ?? 'neutral'];
        const headId = `kanban-${col.id}-title`;
        const onScroll = (e: UIEvent<HTMLUListElement>) => {
          const el = e.currentTarget;
          if (col.hasMore && el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_END) loadMore(col);
        };
        return (
          <section key={col.id} aria-labelledby={headId} className="flex min-w-0 flex-col rounded-card bg-page">
            <header className={cn('flex items-center justify-between gap-2 rounded-t-card text-ink', big ? 'py-3' : 'py-2.5', density === 'compact' ? 'px-2.5' : 'px-3', big ? pro.head : tone.head)}>
              <h3 id={headId} style={big ? { fontSize: col.titleSize ?? headerSize } : undefined} className={cn('flex min-w-0 items-center gap-2', big ? 'font-bold' : 'text-sm font-semibold')}>
                {col.icon && <span aria-hidden="true" className={cn('shrink-0', big ? cn(pro.icon, '[&>svg]:size-5') : tone.icon)}>{col.icon}</span>}
                <span className="truncate">{col.title}</span>
              </h3>
              <span className={cn('rounded-full px-2 py-0.5 font-semibold', big ? 'text-sm' : 'text-xs', tone.pill)} aria-label={`${formatNumber(col.count)} mục`}>{formatNumber(col.count)}</span>
            </header>
            {col.loading ? (
              <div className="p-2"><LoadingSkeleton lines={4} /></div>
            ) : (
              <ul className={cn('space-y-2.5 overflow-y-auto py-2.5', density === 'compact' ? 'px-1.5' : 'px-2')} style={{ maxHeight: listMaxHeight }} onScroll={onScroll}>
                {col.items.length === 0 && <li className="px-1 py-6 text-center text-sm text-muted">{emptyText}</li>}
                {col.items.map((item) => {
                  const key = cardKey(item);
                  const current = key === selectedId;
                  return (
                    <li key={key} data-current={current || undefined}
                      className={cn('relative rounded-card border shadow-card focus-within:ring-brand-600', current && selectedStyle === 'thin' ? 'has-[:focus-visible]:ring-2' : 'focus-within:ring-2', current ? (selectedStyle === 'thin' ? 'border-[#42c14b] bg-surface' : 'border-brand-600 bg-brand-50 ring-1 ring-brand-600') : 'border-line bg-surface hover:border-brand-500')}>
                      <button type="button" aria-label={cardLabel(item)} aria-current={current ? 'true' : undefined}
                        onClick={() => onSelect?.(item, col.id)}
                        className="block w-full rounded-card text-left outline-none">
                        {renderCard(item, { current, columnId: col.id })}
                      </button>
                      {renderActions && <div className="absolute bottom-2 right-2">{renderActions(item, col.id)}</div>}
                    </li>
                  );
                })}
                {col.hasMore && onLoadMore && (
                  <li className="text-center">
                    <Button size="sm" variant="ghost" loading={col.loadingMore} onClick={() => loadMore(col)}>Tải thêm</Button>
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
