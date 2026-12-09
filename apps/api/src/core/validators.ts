import { Transform } from 'class-transformer';
import { Matches, ValidateIf } from 'class-validator';

/** Trim strings. */
export const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
/** Trim strings; blank → null so optional fields can be cleared. */
export const blankToNull = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value));
/** Optional but never null: for NOT NULL columns (explicit null → 400). */
export const notNull = () => ValidateIf((_o, v) => v !== undefined);

/** BIGINT UNSIGNED as a decimal string (no sign, no leading junk, ≤ 20 digits). */
export const DECIMAL_ID_RE = /^\d{1,20}$/;
export const isDecimalId = (v: unknown): v is string => typeof v === 'string' && DECIMAL_ID_RE.test(v);
/** Validator for DTO fields that reference another row by id. */
export const IsDecimalId = (message = 'Mã tham chiếu không hợp lệ') => Matches(DECIMAL_ID_RE, { message });
