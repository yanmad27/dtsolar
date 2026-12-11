'use client';
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, RotateCcw } from 'lucide-react';
import { pageRange, pageWindow } from '@dt/shared';
import { cn } from '../cn';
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
  /** `center` = centred numeric/status column (design 04 "Số công trình"); header and cells. Opt-in. */
  align?: 'left' | 'right' | 'center';
  className?: string;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  caption: string;
  loading?: boolean;
  error?: string | boolean;
  /** Trace id of the failed request; shown under the error ("Mã theo dõi", copyable). Ignored without `error`. */
  errorTraceId?: string;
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
  /** `compact` = design table scale (13px body, 14px header on a 46px band, px-1.5 cells, py-[9px] ≈44.5px rows, tight action gaps; #128/#168). Default `comfortable` (unchanged). */
  density?: 'comfortable' | 'compact';
  /** Adds a checkbox column with select-all (selects the rows shown). Opt-in. */
  selectable?: boolean;
  /** Controlled selection (row keys). Omit for uncontrolled. */
  selectedKeys?: string[];
  onSelectionChange?: (keys: string[]) => void;
  /** Trailing chevron column (›) for navigable rows. Opt-in. */
  chevron?: boolean;
  /** Header of the `rowActions` column (default "Thao tác"). */
  rowActionsHeader?: string;
  /** Footer noun: "Hiển thị a – b trên N <noun>" (default "dòng"). */
  noun?: string;
  /** Overrides the whole footer range text (e.g. "Hiển thị 1–10 trong 126 khách hàng"). Receives raw numbers. Default unchanged. */
  formatRange?: (from: number, to: number, total: number) => ReactNode;
  /** Rows-per-page choices (e.g. alerts [8,20,50]); renders a "<n> / trang" select. Default none for unchanged callers. */
  pageSizeOptions?: readonly number[];
  /** Size is controlled only when both `pageSize` and this callback are given; otherwise the table keeps the choice itself (callback still fires). An external `pageSize` change resets to page 1. */
  onPageSizeChange?: (size: number) => void;
  /** Rows-per-page select before (default, design 04) or after the page buttons. */
  pageSizePosition?: 'before' | 'after';
  /** Design 02 footer: renders a visible label (e.g. "Số dòng/trang") before a select of plain numbers (no "/ trang"). The select is named by this label. Default (unset) keeps the "8 / trang" select. */
  pageSizeLabel?: string;
}

/** A labelled filter control for custom (non-core) controls: label above, control below. */
export function FilterField({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted">{label}</label>
      {children}
    </div>
  );
}

/**
 * Filters area: children are the first row (core Inputs/Selects already carry labels above);
 * `rows` adds further rows. `onReset` shows the navy "Đặt lại bộ lọc" link-button (`resetLabel` to override).
 */
export function FilterBar({ children, rows, onReset, resetLabel = 'Đặt lại bộ lọc' }: { children?: ReactNode; rows?: ReactNode[]; onReset?: () => void; resetLabel?: string }) {
  const rowCls = 'flex flex-wrap items-end gap-3';
  return (
    <div role="search" className="flex flex-col gap-3 border-b border-line p-3">
      <div className={rowCls}>
        {children}
        {onReset && !rows?.length && <ResetLink onReset={onReset} label={resetLabel} />}
      </div>
      {rows?.map((r, i) => (
        <div key={i} className={rowCls}>
          {r}
          {onReset && i === rows.length - 1 && <ResetLink onReset={onReset} label={resetLabel} />}
        </div>
      ))}
    </div>
  );
}

function ResetLink({ onReset, label }: { onReset: () => void; label: string }) {
  return (
    <button type="button" onClick={onReset} className="inline-flex items-center gap-1.5 rounded-control px-2 py-2 text-sm font-medium text-[#001343] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
      <RotateCcw className="h-4 w-4" aria-hidden="true" />
      {label}
    </button>
  );
}

const pageBtn = 'inline-flex h-[30px] min-w-[30px] items-center justify-center rounded-control border px-2 text-[15px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 disabled:cursor-not-allowed';

export function DataTable<T>(p: DataTableProps<T>) {
  const { columns, rows, rowKey, caption, error, onRetry, rowActions, onRowClick } = p;
  const sizeId = useId();
  const [sizeLocal, setSizeLocal] = useState<number | null>(null);
  const sizeControlled = !!p.onPageSizeChange && p.pageSize !== undefined;
  // An external `pageSize` change wins over a size the user picked locally.
  const [propSize, setPropSize] = useState(p.pageSize);
  if (propSize !== p.pageSize) { setPropSize(p.pageSize); setSizeLocal(null); }
  const pageSize = (sizeControlled ? p.pageSize : sizeLocal ?? p.pageSize) ?? p.pageSizeOptions?.[0] ?? 10;
  const compact = p.density === 'compact';
  const cellPad = compact ? 'px-1.5 py-[9px]' : 'px-3 py-2';
  const thPad = compact ? 'px-1.5 py-[13px]' : cellPad; // compact header band ≈ 46px (designs 02/04)
  const alignCls = (a?: Column<T>['align']) => (a === 'right' ? 'text-right' : a === 'center' ? 'text-center' : undefined);
  const [selLocal, setSelLocal] = useState<string[]>([]);
  const selected = p.selectedKeys ?? selLocal;
  const setSelected = (keys: string[]) => { setSelLocal(keys); p.onSelectionChange?.(keys); };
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
  const prevSize = useRef(pageSize);
  // One coordinated page decision per render: a size change sends page 1 (and wins over the out-of-range reconcile);
  // otherwise an out-of-range controlled page is moved to the last valid page, once per value.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally runs every render; guarded by refs, sets state only on a size change
  useEffect(() => {
    const sizeChanged = prevSize.current !== pageSize;
    prevSize.current = pageSize;
    if (sizeChanged) {
      reconciled.current = outOfRange ? pages : null;
      setPageLocal(1);
      if (p.page !== undefined && p.page !== 1) p.onPageChange?.(1);
      return;
    }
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
  const colCount = columns.length + (rowActions ? 1 : 0) + (p.selectable ? 1 : 0) + (p.chevron ? 1 : 0);
  const shownKeys = shown.map(rowKey);
  const selectedShown = shownKeys.filter((k) => selected.includes(k));
  const allSelected = shownKeys.length > 0 && selectedShown.length === shownKeys.length;
  const toggleAll = () => setSelected(allSelected ? selected.filter((k) => !shownKeys.includes(k)) : [...selected, ...shownKeys.filter((k) => !selected.includes(k))]);
  const toggleRow = (k: string) => setSelected(selected.includes(k) ? selected.filter((x) => x !== k) : [...selected, k]);
  const setSize = (n: number) => { setSizeLocal(n); p.onPageSizeChange?.(n); };
  const showFooter = !error && total > 0 && (total > pageSize || !!p.pageSizeOptions);
  const range = pageRange(page, pageSize, total);
  const checkCls = 'block size-4 rounded border-line accent-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600';

  const sizeSelect = (extra?: string) => {
    const opts = p.pageSizeOptions!.includes(pageSize) ? p.pageSizeOptions! : [pageSize, ...p.pageSizeOptions!];
    const cls = 'h-[30px] appearance-none rounded-control border border-line bg-surface pl-2.5 pr-7 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600';
    const label = p.pageSizeLabel;
    const sel0 = (
      <select id={label ? sizeId : undefined} aria-label={label ? undefined : 'Số dòng mỗi trang'} value={pageSize} onChange={(e) => setSize(Number(e.target.value))} className={cls}>
        {opts.map((n) => <option key={n} value={n}>{label ? n : `${n} / trang`}</option>)}
      </select>
    );
    const sel = <span className={cn('relative inline-flex', !label && extra)}>{sel0}<ChevronDown className="pointer-events-none absolute right-2 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" /></span>;
    if (!label) return sel;
    return <span className={cn('inline-flex items-center gap-2', extra)}><label htmlFor={sizeId} className="whitespace-nowrap">{label}</label>{sel}</span>;
  };

  let body: ReactNode;
  if (error) body = <ErrorState message={typeof error === 'string' ? error : undefined} traceId={p.errorTraceId} onRetry={onRetry} />;
  else if (!loading && shown.length === 0) body = <EmptyState title={p.emptyTitle} description={p.emptyDescription} />;
  else body = null;

  return (
    <div className="overflow-hidden rounded-[14px] border border-line-card bg-surface shadow-card">
      {p.filters}
      <div className="overflow-x-auto">
        <table className={cn('w-full border-separate border-spacing-0', compact ? 'text-[13px]' : 'text-sm')} aria-busy={loading || undefined}>
          <caption className="sr-only">{caption}</caption>
          <thead className={'bg-th-band text-left text-sm font-bold text-ink'}>
            <tr>
              {p.selectable && (
                <th scope="col" className={cn(thPad, 'w-10')}>
                  <input type="checkbox" aria-label="Chọn tất cả" className={checkCls} checked={allSelected} ref={(el) => { if (el) el.indeterminate = selectedShown.length > 0 && !allSelected; }} onChange={toggleAll} disabled={shownKeys.length === 0} />
                </th>
              )}
              {columns.map((c) => {
                const active = sort?.key === c.key;
                return (
                  <th key={c.key} scope="col" aria-sort={active ? (sort!.dir === 'asc' ? 'ascending' : 'descending') : undefined} className={cn(thPad, 'font-semibold', alignCls(c.align), c.className)}>
                    {c.sortable ? (
                      <button type="button" onClick={() => setSort(nextSort(sort, c.key))} className="inline-flex items-center gap-1 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
                        {c.header}
                        {active ? (sort!.dir === 'asc' ? <ArrowUp className="h-3 w-3" aria-hidden="true" /> : <ArrowDown className="h-3 w-3" aria-hidden="true" />) : <ChevronsUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />}
                      </button>
                    ) : c.header}
                  </th>
                );
              })}
              {rowActions && <th scope="col" className={cn(thPad, 'text-right font-semibold', p.rowActionsHeader && 'whitespace-nowrap')}>{p.rowActionsHeader ?? 'Thao tác'}</th>}
              {p.chevron && <th scope="col" className="w-8"><span className="sr-only">Chi tiết</span></th>}
            </tr>
          </thead>
          <tbody>
            {loading && Array.from({ length: Math.min(pageSize, 5) }, (_, i) => (
              <tr key={`sk${i}`} data-skeleton-row>
                <td colSpan={colCount} className={cn(cellPad, 'border-t border-line', !compact && 'py-3')}><div className="h-4 animate-pulse rounded bg-slate-200" /></td>
              </tr>
            ))}
            {!loading && !error && shown.map((row) => {
              const k = rowKey(row);
              const isSel = selected.includes(k);
              const idx = shownKeys.indexOf(k);
              const prevSel = idx > 0 && selected.includes(shownKeys[idx - 1]);
              const nextSel = idx < shownKeys.length - 1 && selected.includes(shownKeys[idx + 1]);
              const tdB = cn('border-t', isSel || prevSel ? 'border-transparent' : 'border-line');
              const sh = (first: boolean, last: boolean): CSSProperties | undefined => {
                if (!isSel) return undefined;
                const g = '#16a34a'; // state indicator green kept (decision 5, >=3:1); 1.5px like the design
                const parts = [!prevSel && `inset 0 1.5px 0 0 ${g}`, !nextSel && `inset 0 -1.5px 0 0 ${g}`, first && `inset 1.5px 0 0 0 ${g}`, last && `inset -1.5px 0 0 0 ${g}`].filter(Boolean);
                return {
                  boxShadow: parts.join(','),
                  borderTopLeftRadius: first && !prevSel ? 8 : 0, borderBottomLeftRadius: first && !nextSel ? 8 : 0,
                  borderTopRightRadius: last && !prevSel ? 8 : 0, borderBottomRightRadius: last && !nextSel ? 8 : 0,
                };
              };
              return (
              <tr key={k} aria-selected={p.selectable ? isSel : undefined} onClick={onRowClick ? () => onRowClick(row) : undefined} className={cn(onRowClick && 'cursor-pointer hover:bg-slate-50', isSel && 'bg-brand-50')}>
                {p.selectable && (
                  <td className={cn(cellPad, tdB)} style={sh(true, false)} onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" aria-label={`Chọn dòng ${k}`} className={checkCls} checked={isSel} onChange={() => toggleRow(k)} />
                  </td>
                )}
                {columns.map((c, ci) => (
                  <td key={c.key} style={sh(!p.selectable && ci === 0, !rowActions && !p.chevron && ci === columns.length - 1)} className={cn(cellPad, tdB, alignCls(c.align), c.className)}>
                    {c.cell ? c.cell(row) : String((row as Record<string, unknown>)[c.key] ?? '–')}
                  </td>
                ))}
                {rowActions && <td style={sh(false, !p.chevron)} className={cn(cellPad, tdB, 'text-right')} onClick={(e) => e.stopPropagation()}><div className={cn('flex justify-end', compact ? 'gap-0.5' : 'gap-1')}>{rowActions(row)}</div></td>}
                {p.chevron && <td style={sh(false, true)} className={cn(tdB, 'w-8 pr-2 text-slate-700')}><ChevronRight className="h-5 w-5" strokeWidth={2.25} aria-hidden="true" /></td>}
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {body}
      {showFooter && (
        <nav aria-label="Phân trang" className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2 text-[15px] text-ink">
          <span>{p.formatRange ? p.formatRange(range.from, range.to, total) : <>Hiển thị {formatNumber(range.from)} – {formatNumber(range.to)} trên {formatNumber(total)} {p.noun ?? 'dòng'}</>}</span>
          <div className="flex flex-wrap items-center gap-1">
            {p.pageSizeOptions && p.pageSizePosition !== 'after' && (
              sizeSelect()
            )}
            <button type="button" aria-label="Trang trước" className={cn(pageBtn, 'border-line bg-surface shadow-sm')} disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button>
            {pageWindow(page, pages).map((it, i) => it === 'ellipsis'
              ? <span key={`e${i}`} className="px-1" aria-hidden="true">…</span>
              : <button key={it} type="button" aria-label={`Trang ${it}`} aria-current={it === page ? 'page' : undefined} onClick={() => setPage(it)} className={cn(pageBtn, it === page ? 'border-pager bg-pager font-bold text-white' : 'border-line bg-surface text-ink hover:bg-slate-50')}>{formatNumber(it)}</button>)}
            <button type="button" aria-label="Trang sau" className={cn(pageBtn, 'border-line bg-surface shadow-sm')} disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
            {p.pageSizeOptions && p.pageSizePosition === 'after' && (
              sizeSelect('ml-2')
            )}
          </div>
        </nav>
      )}
    </div>
  );
}
