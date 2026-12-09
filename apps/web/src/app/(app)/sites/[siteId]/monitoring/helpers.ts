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

export type ChartRow = { label: string; powerKw: number | null; irradianceWm2: number | null; energyKwh: number };
export const toChartRows = (points: MonitoringPoint[]): ChartRow[] =>
  points.map((p) => ({ label: p.label, powerKw: p.powerKw, irradianceWm2: p.irradianceWm2, energyKwh: p.energyKwh }));

export const INVERTER_STATUS: Record<MonitoringInverter['status'], { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  online: { label: 'Khỏe mạnh', tone: 'success' },
  warning: { label: 'Cảnh báo nhẹ', tone: 'warning' },
  offline: { label: 'Mất kết nối', tone: 'danger' },
};
