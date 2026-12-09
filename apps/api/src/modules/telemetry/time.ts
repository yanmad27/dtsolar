/**
 * Vietnam business time. Storage is UTC; every day/month/year bucket is a UTC+7 calendar bucket (no DST in Vietnam).
 * A local date `D` covers [D-1 17:00:00Z, D 17:00:00Z): 16:59:59Z belongs to D, 17:00:00Z to D+1.
 * Dates are `yyyy-MM-dd` strings (never Date) so they cannot drift with the host timezone.
 */
export const VN_OFFSET_MS = 7 * 3_600_000;
export const DAY_MS = 86_400_000;
export const SLOT_MINUTES = 15;
export const SLOT_HOURS = SLOT_MINUTES / 60;
/** Local hours of the stored daily curve (inclusive on both ends: 05:00 and 18:00 are zero-power edge samples). */
export const DAY_FIRST_HOUR = 5;
export const DAY_LAST_HOUR = 18;
export const SLOTS_PER_DAY = ((DAY_LAST_HOUR - DAY_FIRST_HOUR) * 60) / SLOT_MINUTES + 1;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** UTC instant -> local (UTC+7) calendar date. */
export const localDateOf = (utc: Date): string => new Date(utc.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);

/** Start (inclusive) of local date `d` as a UTC instant. */
export const localDayStart = (d: string): Date => new Date(Date.parse(`${d}T00:00:00Z`) - VN_OFFSET_MS);

export const addDays = (d: string, n: number): string => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
export const monthStart = (d: string): string => `${d.slice(0, 7)}-01`;
export const monthEnd = (d: string): string => { const n = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)); return n.toISOString().slice(0, 10); };
export const yearStart = (d: string): string => `${d.slice(0, 4)}-01-01`;
export const yearEnd = (d: string): string => `${d.slice(0, 4)}-12-31`;

/** UTC instants of the stored 15-minute slots of local date `d` (05:00..18:00 local, 53 slots). */
export function slotsOfDay(d: string): Date[] {
  const start = localDayStart(d).getTime();
  return Array.from({ length: SLOTS_PER_DAY }, (_, i) => new Date(start + (DAY_FIRST_HOUR * 60 + i * SLOT_MINUTES) * 60_000));
}

/** `yyyy-MM-dd HH:mm:ss` (UTC) for raw SQL. */
export const sqlDateTime = (d: Date): string => d.toISOString().slice(0, 19).replace('T', ' ');
export const localHHmm = (utc: Date): string => new Date(utc.getTime() + VN_OFFSET_MS).toISOString().slice(11, 16);
