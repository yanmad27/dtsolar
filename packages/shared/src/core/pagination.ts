/** Bounds enforced by the API for every list endpoint. */
export const PAGE_MAX = 100000;
export const PAGE_SIZE_MAX = 100;
export const PAGE_SIZE_DEFAULT = 10;

/** Response envelope of every list endpoint. `summary` is feature-specific (KPI cards etc.). */
export interface ListResponse<T, S = undefined> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  summary?: S;
}

export type SortOrder = 'asc' | 'desc';

/** Rows-per-page options offered by default. Tables override per screen (see `TABLE_PAGE_SIZES`). */
export const PAGE_SIZE_OPTIONS: readonly number[] = [10, 20, 50];

export interface PageSizeConfig {
  /** Initial page size; must be one of `options`. */
  default: number;
  options: readonly number[];
}

/** Per-table page-size presets matching the designs (customers 10/20/50, alerts 8/20/50). */
export const TABLE_PAGE_SIZES = {
  default: { default: PAGE_SIZE_DEFAULT, options: PAGE_SIZE_OPTIONS },
  customers: { default: 10, options: [10, 20, 50] },
  alerts: { default: 8, options: [8, 20, 50] },
} as const satisfies Record<string, PageSizeConfig>;

const validSize = (n: number) => Number.isInteger(n) && n > 0 && n <= PAGE_SIZE_MAX;

/** `size` if it is a valid allowed option; else the first valid option; else PAGE_SIZE_DEFAULT. Valid = integer 1…PAGE_SIZE_MAX. */
export function normalizePageSize(size: number, options: readonly number[] = PAGE_SIZE_OPTIONS): number {
  const valid = options.filter(validSize);
  if (validSize(size) && valid.includes(size)) return size;
  return valid[0] ?? PAGE_SIZE_DEFAULT;
}

/** 1-based inclusive item range shown on `page`, e.g. {from:1,to:10} of 126. Empty list → {0,0}. */
export function pageRange(page: number, pageSize: number, total: number): { from: number; to: number } {
  if (total <= 0 || pageSize <= 0) return { from: 0, to: 0 };
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const p = Math.min(Math.max(1, page), pages);
  return { from: (p - 1) * pageSize + 1, to: Math.min(p * pageSize, total) };
}

export type PageItem = number | 'ellipsis';

/**
 * Numbered page buttons with ellipsis. ≤7 pages: all. Otherwise at most 7 entries:
 * near the start `1 2 3 4 5 … N`, near the end `1 … N-4 … N`, in the middle `1 … p-1 p p+1 … N`.
 */
export function pageWindow(page: number, pages: number): PageItem[] {
  const last = Math.max(1, Math.floor(pages));
  const p = Math.min(Math.max(1, Math.floor(page)), last);
  if (last <= 7) return Array.from({ length: last }, (_, i) => i + 1);
  if (p <= 4) return [1, 2, 3, 4, 5, 'ellipsis', last];
  if (p >= last - 3) return [1, 'ellipsis', last - 4, last - 3, last - 2, last - 1, last];
  return [1, 'ellipsis', p - 1, p, p + 1, 'ellipsis', last];
}
