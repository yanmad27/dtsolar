'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import { cn } from '../cn';
import { Button } from '../ui/Button';
import { EmptyState, ErrorState } from '../feedback/states';
import { formatNumber } from '../format';
import { nextSort, pageCount, paginate, sortRows, type SortState } from './tableLogic';

export interface Column<T> {
  key: string;
  header: string;
  cell?: (row: T) => ReactNode;
  /** Comparable value for sorting (defaults to `row[key]`). Setting `sortable` enables the header button. */
  sortValue?: (row: T) => unknown;
  sortable?: boolean;
  align?: 'left' | 'right';
  className?: string;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  caption: string;
  loading?: boolean;
  error?: string | boolean;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  /** Filters bar slot (render a FilterBar) shown above the table. */
  filters?: ReactNode;
  /** Last "Thao tác" column. */
  rowActions?: (row: T) => ReactNode;
  onRowClick?: (row: T) => void;
  defaultSort?: SortState | null;
  defaultPage?: number;
  pageSize?: number;
  /** Server mode: pass `total` + `page` + `onPageChange` (and `sort`/`onSortChange`); rows are shown as given. */
  total?: number;
  page?: number;
  onPageChange?: (page: number) => void;
  sort?: SortState | null;
  onSortChange?: (s: SortState | null) => void;
}

/** Filters row: put Inputs/Selects as children; `onReset` adds "Xóa bộ lọc". */
export function FilterBar({ children, onReset }: { children: ReactNode; onReset?: () => void }) {
  return (
    <div role="search" className="flex flex-wrap items-end gap-3 border-b border-line p-3">
      {children}
      {onReset && <Button variant="ghost" size="sm" onClick={onReset}>Xóa bộ lọc</Button>}
    </div>
  );
}

export function DataTable<T>(p: DataTableProps<T>) {
  const { columns, rows, rowKey, caption, error, onRetry, rowActions, onRowClick } = p;
  const pageSize = p.pageSize ?? 10;
  const server = p.total !== undefined;
  const [sortLocal, setSortLocal] = useState<SortState | null>(p.defaultSort ?? null);
  const [pageLocal, setPageLocal] = useState(p.defaultPage ?? 1);
  const sort = p.sort !== undefined ? p.sort : sortLocal;
  const total = p.total ?? rows.length;
  const pages = pageCount(total, pageSize);
  const requested = Math.max(1, p.page ?? pageLocal);
  const page = Math.min(requested, pages);
  // Controlled mode: the parent's page is out of range (e.g. total shrank). Ask it to move to the last valid page, once per value.
  const outOfRange = server && !!p.onPageChange && requested > pages;
  const reconciled = useRef<number | null>(null);
  useEffect(() => {
    if (!outOfRange) { reconciled.current = null; return; }
    if (reconciled.current === pages) return;
    reconciled.current = pages;
    p.onPageChange?.(pages);
  });
  const setSort = (s: SortState | null) => { setSortLocal(s); p.onSortChange?.(s); if (!server) setPageLocal(1); };
  const setPage = (n: number) => { setPageLocal(n); p.onPageChange?.(n); };

  const getVal = (row: T, key: string) => {
    const c = columns.find((x) => x.key === key);
    return c?.sortValue ? c.sortValue(row) : (row as Record<string, unknown>)[key];
  };
  const loading = p.loading || outOfRange; // stale rows are hidden while the parent reconciles the page
  const shown = server ? rows : paginate(sortRows(rows, sort, getVal), page, pageSize);
  const colCount = columns.length + (rowActions ? 1 : 0);

  let body: ReactNode;
  if (error) body = <ErrorState message={typeof error === 'string' ? error : undefined} onRetry={onRetry} />;
  else if (!loading && shown.length === 0) body = <EmptyState title={p.emptyTitle} description={p.emptyDescription} />;
  else body = null;

  return (
    <div className="overflow-hidden rounded-card border border-line bg-surface shadow-card">
      {p.filters}
      <div className="overflow-x-auto">
        <table className="w-full text-sm" aria-busy={loading || undefined}>
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-slate-50 text-left text-xs uppercase text-muted">
            <tr>
              {columns.map((c) => {
                const active = sort?.key === c.key;
                return (
                  <th key={c.key} scope="col" aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined} className={cn('px-3 py-2 font-medium', c.align === 'right' && 'text-right', c.className)}>
                    {c.sortable ? (
                      <button type="button" onClick={() => setSort(nextSort(sort, c.key))} className="inline-flex items-center gap-1 uppercase hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
                        {c.header}
                        {active ? (sort!.dir === 'asc' ? <ArrowUp className="h-3 w-3" aria-hidden="true" /> : <ArrowDown className="h-3 w-3" aria-hidden="true" />) : <ChevronsUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />}
                      </button>
                    ) : c.header}
                  </th>
                );
              })}
              {rowActions && <th scope="col" className="px-3 py-2 text-right font-medium">Thao tác</th>}
            </tr>
          </thead>
          <tbody>
            {loading && Array.from({ length: Math.min(pageSize, 5) }, (_, i) => (
              <tr key={`sk${i}`} data-skeleton-row className="border-t border-line">
                <td colSpan={colCount} className="px-3 py-3"><div className="h-4 animate-pulse rounded bg-slate-200" /></td>
              </tr>
            ))}
            {!loading && !error && shown.map((row) => (
              <tr key={rowKey(row)} onClick={onRowClick ? () => onRowClick(row) : undefined} className={cn('border-t border-line', onRowClick && 'cursor-pointer hover:bg-slate-50')}>
                {columns.map((c) => (
                  <td key={c.key} className={cn('px-3 py-2', c.align === 'right' && 'text-right', c.className)}>
                    {c.cell ? c.cell(row) : String((row as Record<string, unknown>)[c.key] ?? '–')}
                  </td>
                ))}
                {rowActions && <td className="px-3 py-2 text-right" onClick={(e) => e.stopPropagation()}><div className="flex justify-end gap-1">{rowActions(row)}</div></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {body}
      {!error && total > pageSize && (
        <nav aria-label="Phân trang" className="flex items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs text-muted">
          <span>Trang {formatNumber(page)} / {formatNumber(pages)} · {formatNumber(total)} dòng</span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</Button>
            <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Sau</Button>
          </div>
        </nav>
      )}
    </div>
  );
}
