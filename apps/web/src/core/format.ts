const LOCALE = 'vi-VN';
const nf = new Map<string, Intl.NumberFormat>();
function fmt(digits: number, style: 'decimal' | 'percent' = 'decimal'): Intl.NumberFormat {
  const k = `${style}:${digits}`;
  let f = nf.get(k);
  if (!f) { f = new Intl.NumberFormat(LOCALE, { style, minimumFractionDigits: digits, maximumFractionDigits: digits }); nf.set(k, f); }
  return f;
}
const dash = '–';
const ok = (n: number | null | undefined): n is number => typeof n === 'number' && Number.isFinite(n);

/** vi-VN number: `1.000,00`. Null/NaN → "–". */
export function formatNumber(n: number | null | undefined, digits = 0): string {
  return ok(n) ? fmt(digits).format(n) : dash;
}
/** Power: `86,24 MWp`. Input in MWp. */
export function formatMWp(n: number | null | undefined, digits = 2): string {
  return ok(n) ? `${formatNumber(n, digits)} MWp` : dash;
}
/** Energy: `1.250,5 kWh`. Input in kWh. */
export function formatKWh(n: number | null | undefined, digits = 1): string {
  return ok(n) ? `${formatNumber(n, digits)} kWh` : dash;
}
/** Percent from a 0–100 value: `87,5%` (no space, as in the designs). */
export function formatPercent(n: number | null | undefined, digits = 1): string {
  return ok(n) ? `${formatNumber(n, digits)}%` : dash;
}
/** dd/MM/yyyy from `yyyy-MM-dd…` ISO text (no timezone shift) or a Date (local fields). */
export function formatDate(v: string | Date | null | undefined): string {
  if (v == null || v === '') return dash;
  if (typeof v === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : dash;
  }
  if (Number.isNaN(v.getTime())) return dash;
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(v.getDate())}/${p(v.getMonth() + 1)}/${v.getFullYear()}`;
}
