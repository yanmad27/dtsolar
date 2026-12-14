import type { MonitoringInverter, MonitoringPoint, MonitoringRange } from '@dt/shared';
import { formatNumber } from '@/core';

export const EMPTY = '—';

/** Null / NaN is "unknown" and renders "—", never 0. */
export function fmt(value: number | null | undefined, unit: string, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return EMPTY;
  return `${formatNumber(value, digits)} ${unit}`;
}

/** Energy: kWh below 1.000, MWh above. Null stays "—". */
export function fmtEnergy(kwh: number | null | undefined): string {
  if (kwh === null || kwh === undefined || Number.isNaN(kwh)) return EMPTY;
  return Math.abs(kwh) >= 1000 ? `${formatNumber(kwh / 1000, 2)} MWh` : `${formatNumber(kwh, 1)} kWh`;
}

export function fmtDelta(percent: number | null | undefined, suffix = '%'): string | null {
  if (percent === null || percent === undefined || Number.isNaN(percent)) return null;
  return `${percent > 0 ? '+' : ''}${formatNumber(percent, 1)}${suffix}`;
}

export const RANGE_LABELS: Record<MonitoringRange, string> = { day: 'Ngày', month: 'Tháng', year: 'Năm' };
export const CHART_TITLES: Record<MonitoringRange, string> = {
  day: 'Đường cong công suất trong ngày', month: 'Sản lượng theo ngày', year: 'Sản lượng theo tháng',
};

/** Step an ISO day by one period of `range` (day → ±1 day, month → ±1 month, year → ±1 year), clamped to the last day of the month. */
export function shiftDate(iso: string, range: MonitoringRange, delta: 1 | -1): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  if (range === 'day') {
    const t = new Date(Date.UTC(y, m - 1, d + delta));
    return t.toISOString().slice(0, 10);
  }
  const months = range === 'month' ? delta : 12 * delta;
  const idx = y * 12 + (m - 1) + months;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/**
 * URL `date` → a full valid ISO day, or '' (the default). Accepts a real calendar day `yyyy-MM-dd`, and for coarser ranges
 * `yyyy-MM` (month, year) or `yyyy` (year), expanded to the first day. A coarser value than the range needs (e.g. `2025-01`
 * for the day view) is also expanded to its first day, so switching range never leaves a mismatched precision.
 */
export function normalizeUrlDate(raw: string | null | undefined, range: MonitoringRange): string {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(raw ?? '');
  if (!m) return '';
  const [y, mo, d] = [Number(m[1]), m[2] ? Number(m[2]) : 1, m[3] ? Number(m[3]) : 1];
  if (!m[2] && range !== 'year') return ''; // `yyyy` only makes sense for the year view
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (y < 1900 || t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return '';
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export type ChartRow = { label: string; powerKw: number | null; irradianceWm2: number | null; energyKwh: number | null };
export const toChartRows = (points: MonitoringPoint[]): ChartRow[] =>
  points.map((p) => ({ label: p.label, powerKw: p.powerKw, irradianceWm2: p.irradianceWm2, energyKwh: p.energyKwh }));

export const INVERTER_STATUS: Record<MonitoringInverter['status'], { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  online: { label: 'Khỏe mạnh', tone: 'success' },
  warning: { label: 'Cảnh báo nhẹ', tone: 'warning' },
  offline: { label: 'Mất kết nối', tone: 'danger' },
};
