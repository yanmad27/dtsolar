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
