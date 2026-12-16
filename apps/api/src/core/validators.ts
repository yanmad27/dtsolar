import { Transform } from 'class-transformer';
import { Matches, ValidateIf } from 'class-validator';

/** Trim strings. */
export const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
/** Trim strings; blank → null so optional fields can be cleared. */
export const blankToNull = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value));
/** Optional but never null: for NOT NULL columns (explicit null → 400). */
export const notNull = () => ValidateIf((_o, v) => v !== undefined);

const PG_BIGINT_MAX = '9223372036854775807';
/** Regex source for decimal strings of 1..19 digits whose value is ≤ PG_BIGINT_MAX (no BigInt parsing, linear match). */
const boundedDigits = (): string => {
  const alts = ['\\d{1,18}'];
  for (let i = 0; i < PG_BIGINT_MAX.length; i++) {
    const d = Number(PG_BIGINT_MAX[i]);
    if (d > 0) alts.push(`${PG_BIGINT_MAX.slice(0, i)}[0-${d - 1}]\\d{${PG_BIGINT_MAX.length - 1 - i}}`);
  }
  alts.push(PG_BIGINT_MAX);
  return alts.join('|');
};

/**
 * Decimal id that fits PostgreSQL `bigint` (0..9223372036854775807). Shape is unchanged from before
 * (digits only, ≤ 20 chars, '0' and leading zeros still accepted); only values above the bigint max are
 * rejected, so an oversized id is a 404/400 instead of SQLSTATE 22003 → 500.
 */
export const DECIMAL_ID_RE = new RegExp(`^(?=\\d{1,20}$)0*(?:${boundedDigits()})$`);
export const isDecimalId = (v: unknown): v is string => typeof v === 'string' && DECIMAL_ID_RE.test(v);
/** Validator for DTO fields that reference another row by id (same bound as `isDecimalId`). */
export const IsDecimalId = (message = 'Mã tham chiếu không hợp lệ') => Matches(DECIMAL_ID_RE, { message });
