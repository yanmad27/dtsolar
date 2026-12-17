import { CONNECTOR_VENDOR_LABELS, type ConnectorVendor } from '@dt/shared';
import { formatNumber } from '@/core';
import { formatVnDate, vnDateOf } from '@/core';

export const DASH = '—';
const ok = (n: number | null | undefined): n is number => n !== null && n !== undefined && !Number.isNaN(n);

/** kW → "61,2 MWp" (the design shows site-scale power in MWp). */
export const fmtMwp = (kw: number | null | undefined, digits = 1) => (ok(kw) ? `${formatNumber(kw / 1000, digits)} MWp` : DASH);
/** Power / energy in the site's display scale: MWp / MWh for MWp-scale sites (design 06), kW / kWh below 1 MWp. */
export const fmtPowerU = (kw: number | null | undefined, small: boolean, digits = 1) => (small ? (ok(kw) ? `${formatNumber(kw, digits)} kW` : DASH) : fmtMwp(kw, digits));
export const fmtEnergyU = (kwh: number | null | undefined, small: boolean, digits = 1) => {
  if (!ok(kwh)) return DASH;
  if (!small) return fmtMwh(kwh, digits);
  // Small sites switch to MWh from 1.000 kWh so a daily total never needs more than "999,9 kWh" / "123,46 MWh" of width.
  return Math.abs(kwh) >= 1000 ? fmtMwh(kwh, 2) : `${formatNumber(kwh, digits)} kWh`;
};
/** kWh → "405,8 MWh". */
export const fmtMwh = (kwh: number | null | undefined, digits = 1) => (ok(kwh) ? `${formatNumber(kwh / 1000, digits)} MWh` : DASH);
export const fmtPct = (p: number | null | undefined, digits = 1) => (ok(p) ? `${formatNumber(p, digits)} %` : DASH);

/** Explicit sign, vi-VN decimals: "+2,8" / "−1,3". */
export function signed(n: number, digits = 1): string {
  const body = formatNumber(Math.abs(n), digits);
  return n > 0 ? `+${body}` : n < 0 ? `−${body}` : body;
}

export type Trend = 'up' | 'down' | 'flat';
export const trendOf = (n: number): Trend => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');

/** "dd/MM" of a `yyyy-MM-dd` day. */
export const shortDay = (iso: string) => formatVnDate(iso).slice(0, 5);

const TZ = 'Asia/Ho_Chi_Minh';
export const eventDate = (at: string) => formatVnDate(vnDateOf(new Date(at)));
export const eventTime = (at: string) => new Date(at).toLocaleTimeString('vi-VN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });

/** Temperature band shown under the inverter temperature KPI (hot above 60 °C mean). */
export const tempNote = (meanC: number | null) => (meanC === null ? DASH : meanC >= 60 ? 'Cao (trung bình)' : 'Ổn định (trung bình)');

/** "INV-01 (String 1)" → { code: 'INV-01', string: '(String 1)' }. */
export function splitLabel(label: string, code: string): { code: string; rest: string } {
  return label.startsWith(code) ? { code, rest: label.slice(code.length).trim() } : { code: label, rest: '' };
}

/** "Huawei FusionSolar" → "Huawei" (first word of the connector label). */
export const vendorShort = (v: string): string => (CONNECTOR_VENDOR_LABELS[v as ConnectorVendor] ?? v).split(' ')[0];
/** Distinct vendors of a device list, in first-seen order. */
export const vendorsOf = (rows: { vendor: ConnectorVendor }[]): ConnectorVendor[] => [...new Set(rows.map((r) => r.vendor))];
