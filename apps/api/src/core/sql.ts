/** PostgreSQL raw-SQL helpers (`$n` placeholders). Prefer QueryBuilder; use these for the raw `query()` sites. Identifiers/table names must be trusted, never user input. */

/** Positional placeholder: `ph(1)` → `$1`. */
export const ph = (n: number): string => `$${n}`;

/** `n` placeholders starting at `$start`: `phs(3, 2)` → `$2, $3, $4`. */
export const phs = (n: number, start = 1): string => Array.from({ length: n }, (_, i) => ph(start + i)).join(', ');

/** Double-quote an identifier (embedded quotes doubled). */
export const quoteId = (id: string): string => `"${id.replace(/"/g, '""')}"`;

/**
 * `col = ANY($n::bigint[])` replacing MySQL `col IN (?)`. Pass the id array as ONE parameter (`params: [ids]`); the explicit cast is
 * required, an untyped array fails against bigint columns. An empty array matches nothing. Ids must already be validated decimal strings (`isDecimalId`): a non-numeric value raises 22P02 (500). `col` is a trusted column expression.
 */
export const inList = (col: string, n: number): string => `${col} = ANY($${n}::bigint[])`;

export interface UpsertOptions {
  /** `ON CONFLICT … DO NOTHING` (also the fallback when every column is a conflict column). */
  doNothing?: boolean;
  /** Columns to overwrite from the proposed row; default: every column not in `conflictCols`. */
  update?: string[];
  /** Append `RETURNING <cols>`. */
  returning?: string[];
}

/**
 * Limits: `doNothing` + `returning` yields no row on conflict; partial/expression unique indexes cannot be targeted (needs `ON CONFLICT … WHERE`, unsupported).
 * `INSERT INTO t (cols) VALUES ($1…) ON CONFLICT (conflictCols) DO UPDATE SET c = EXCLUDED.c | DO NOTHING`. Params follow `cols` order. */
export function upsertSql(table: string, cols: string[], conflictCols: string[], opts: UpsertOptions = {}): string {
  const update = opts.update ?? cols.filter((c) => !conflictCols.includes(c));
  const action = opts.doNothing || update.length === 0
    ? 'DO NOTHING'
    : `DO UPDATE SET ${update.map((c) => `${quoteId(c)} = EXCLUDED.${quoteId(c)}`).join(', ')}`;
  const ret = opts.returning?.length ? ` RETURNING ${opts.returning.map(quoteId).join(', ')}` : '';
  return `INSERT INTO ${quoteId(table)} (${cols.map(quoteId).join(', ')}) VALUES (${phs(cols.length)}) ON CONFLICT (${conflictCols.map(quoteId).join(', ')}) ${action}${ret}`;
}
