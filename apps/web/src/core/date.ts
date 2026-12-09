/**
 * Vietnam-day date utilities (UTC+7, no DST). Pure: they take "now" as an argument, never read the clock.
 * Screens get "now" from `useOrgNow()` (the org's demo clock or real time), never from `new Date()`.
 * Calendar days are `yyyy-MM-dd` strings in Vietnam time; instants are UTC `Date`s / ISO strings.
 */
export const VN_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar day `yyyy-MM-dd`. */
export function isVnDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** The Vietnam calendar day (`yyyy-MM-dd`) containing the instant. 17:00 UTC is already the next VN day. */
export function vnDateOf(instant: Date): string {
  return new Date(instant.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** The UTC instant of 00:00 Vietnam time on `date`. */
export function vnDayStart(date: string): Date {
  if (!isVnDate(date)) throw new RangeError(`Invalid date: ${date}`);
  return new Date(Date.parse(`${date}T00:00:00.000Z`) - VN_OFFSET_MS);
}

/** `date` shifted by whole days (calendar arithmetic). */
export function addVnDays(date: string, days: number): string {
  if (!isVnDate(date)) throw new RangeError(`Invalid date: ${date}`);
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** dd/MM/yyyy of a `yyyy-MM-dd` day. */
export function formatVnDate(date: string): string {
  const m = DATE_RE.exec(date);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '–';
}

/** dd/MM/yyyy of the Vietnam day containing the instant. */
export function formatVnInstant(instant: Date): string { return formatVnDate(vnDateOf(instant)); }

export interface DayRange { from: string; to: string } // both inclusive, as shown in the UI
export interface ApiRange { from: string; to: string } // ISO instants: from inclusive, to EXCLUSIVE (next VN midnight)

/** UI range (inclusive end day) → API range. A same-day range covers exactly that VN day. */
export function toApiRange(range: DayRange): ApiRange {
  if (range.to < range.from) throw new RangeError('Range end is before its start');
  return { from: vnDayStart(range.from).toISOString(), to: vnDayStart(addVnDays(range.to, 1)).toISOString() };
}

export type RangePresetId = '7d' | '30d' | '90d';
export const RANGE_PRESETS: { id: RangePresetId; days: number; label: string }[] = [
  { id: '7d', days: 7, label: '7 ngày qua' },
  { id: '30d', days: 30, label: '30 ngày qua' },
  { id: '90d', days: 90, label: '90 ngày qua' },
];

/** The N Vietnam days ending today (inclusive), resolved against the org's now. */
export function resolvePreset(id: RangePresetId, now: Date): DayRange {
  const p = RANGE_PRESETS.find((x) => x.id === id);
  if (!p) throw new RangeError(`Unknown preset: ${id}`);
  const to = vnDateOf(now);
  return { from: addVnDays(to, -(p.days - 1)), to };
}

/** `(14/01/2025 – 20/01/2025)` */
export function formatRange(range: DayRange): string {
  return `(${formatVnDate(range.from)} – ${formatVnDate(range.to)})`;
}

/** `7 ngày qua (14/01/2025 – 20/01/2025)` */
export function presetLabel(id: RangePresetId, now: Date): string {
  const p = RANGE_PRESETS.find((x) => x.id === id);
  if (!p) throw new RangeError(`Unknown preset: ${id}`);
  return `${p.label} ${formatRange(resolvePreset(id, now))}`;
}
