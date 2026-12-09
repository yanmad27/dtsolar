export type SortDir = 'asc' | 'desc';
export interface SortState { key: string; dir: SortDir }

const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'base' });
export function compareValues(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1; // nulls last
  if (b == null) return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return collator.compare(String(a), String(b));
}

/** Stable, non-mutating sort. `get` extracts the comparable value for the sort key. */
export function sortRows<T>(rows: readonly T[], sort: SortState | null, get: (row: T, key: string) => unknown): T[] {
  if (!sort) return [...rows];
  const m = sort.dir === 'asc' ? 1 : -1;
  return rows
    .map((r, i) => ({ r, i }))
    .sort((x, y) => (compareValues(get(x.r, sort.key), get(y.r, sort.key)) * m) || x.i - y.i)
    .map((x) => x.r);
}

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
}
export function paginate<T>(rows: readonly T[], page: number, pageSize: number): T[] {
  const p = Math.min(Math.max(1, page), pageCount(rows.length, pageSize));
  return rows.slice((p - 1) * pageSize, p * pageSize);
}
/** Next direction when a header is clicked: asc → desc → none. */
export function nextSort(cur: SortState | null, key: string): SortState | null {
  if (!cur || cur.key !== key) return { key, dir: 'asc' };
  return cur.dir === 'asc' ? { key, dir: 'desc' } : null;
}
