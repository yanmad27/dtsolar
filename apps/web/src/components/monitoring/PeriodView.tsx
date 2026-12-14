'use client';
import { Droplets, Gauge, Sun, Thermometer, Wind, Zap, BarChart3 } from 'lucide-react';
import type { MonitoringInverter, MonitoringRange } from '@dt/shared';
import { vendorShort, vendorsOf } from './format';
import { DESIGN_TABLE, NUM_COL, STATUS_CHIP, STATUS_CHIP_TONE } from './designTable';
import { Badge, BarChart, Card, DataTable, EmptyState, ErrorState, LoadingSkeleton, StatCard, Text, formatDate, formatNumber, type Column } from '@/core';
import { HttpError } from '@/lib/api/client';
import { useSiteMonitoring } from '@/lib/api/hooks';
import { CHART_TITLES, EMPTY, INVERTER_STATUS, RANGE_LABELS, fmt, fmtDelta, fmtEnergy, toChartRows } from '@/app/(app)/sites/[siteId]/monitoring/helpers';
import { errorStateProps } from '@/lib/api/errors';

const formatTime = (iso: string) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });

const inverterColumns: Column<MonitoringInverter>[] = [
  { key: 'code', header: 'Thiết bị', cell: (i) => <><b>{i.code}</b>{i.model ? <small> ({i.model})</small> : null}</> },
  { key: 'status', header: 'Trạng thái', cell: (i) => <Badge tone={INVERTER_STATUS[i.status].tone} className={`${STATUS_CHIP} ${STATUS_CHIP_TONE[INVERTER_STATUS[i.status].tone] ?? ''}`}>{INVERTER_STATUS[i.status].label}</Badge> },
  { key: 'voltageV', header: 'Điện áp (V)', className: NUM_COL, cell: (i) => (i.voltageV === null ? EMPTY : formatNumber(i.voltageV, 1)) },
  { key: 'currentA', header: 'Dòng điện (A)', className: NUM_COL, cell: (i) => (i.currentA === null ? EMPTY : formatNumber(i.currentA, 1)) },
  { key: 'temperatureC', header: 'Nhiệt độ (°C)', className: NUM_COL, cell: (i) => (i.temperatureC === null ? EMPTY : formatNumber(i.temperatureC, 1)) },
  { key: 'energyKwh', header: 'Sản lượng', className: NUM_COL, cell: (i) => fmtEnergy(i.energyKwh) },
];

/** Month / year views: energy bars per day / month (no design exists for them; kept from the pre-parity page). */
export function PeriodView({ siteId, range, date, demo }: { siteId: string; range: Exclude<MonitoringRange, 'day'>; date: string; demo: boolean }) {
  const q = useSiteMonitoring(siteId, range, date);
  if (q.isPending) return <LoadingSkeleton lines={6} />;
  if (q.error || !q.data) {
    if (q.error instanceof HttpError && q.error.status === 404) return <EmptyState title="Không tìm thấy công trình" />;
    return <ErrorState message="Không tải được dữ liệu giám sát." {...errorStateProps(q.error)} onRetry={() => void q.refetch()} />;
  }
  const d = q.data;
  const k = d.kpis;
  const sim = demo || !d.simulated ? undefined : <Badge tone="warning">mô phỏng</Badge>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-4">
        <StatCard label="Công suất đỉnh" value={fmt(k.peakPowerKw, 'kW')} icon={<Zap size={18} />} simulated={!demo && d.simulated} />
        <StatCard label={`Sản lượng ${RANGE_LABELS[range].toLowerCase()}`} value={fmtEnergy(k.energyKwh)} delta={k.energyChangePercent ?? undefined} icon={<BarChart3 size={18} />} simulated={!demo && d.simulated} />
        <StatCard label="PR" value={fmt(k.prPercent, '%')} deltaAbs={k.prChangePoints ?? undefined} deltaLabel="điểm %" icon={<Gauge size={18} />} simulated={!demo && d.simulated} />
        <StatCard label="Nhiệt độ inverter" value={fmt(k.inverterTempC, '°C')} icon={<Thermometer size={18} />} simulated={!demo && d.simulated} />
      </div>
      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2">
          <Card badge={sim} actions={<Text variant="muted">Tổng: {fmtEnergy(k.energyKwh)} {fmtDelta(k.energyChangePercent) && `(${fmtDelta(k.energyChangePercent)})`}</Text>}>
            {!d.hasData ? <EmptyState title="Chưa có dữ liệu" description="Kỳ này chưa có dữ liệu vận hành." /> : (
              <BarChart data={toChartRows(d.points)} xKey="label" title={CHART_TITLES[range]} unit="kWh" height={300} series={[{ key: 'energyKwh', label: 'Sản lượng (kWh)' }]} />
            )}
          </Card>
        </div>
        <Card title="Thời tiết tại công trình" badge={sim}>
          {d.weather ? (
            <div className="space-y-1">
              <Text variant="headline">{formatNumber(d.weather.temperatureC, 1)} °C · {d.weather.condition}</Text>
              <Text><Droplets size={14} className="inline" /> Độ ẩm: {formatNumber(d.weather.humidityPercent, 0)} %</Text>
              <Text><Wind size={14} className="inline" /> Gió: {formatNumber(d.weather.windMs, 1)} m/s</Text>
              <Text><Sun size={14} className="inline" /> Bức xạ: {formatNumber(d.weather.irradianceWm2, 0)} W/m²</Text>
              <Text variant="muted">Cập nhật {formatTime(d.weather.at)}</Text>
            </div>
          ) : <EmptyState title="Chưa có dữ liệu thời tiết" />}
        </Card>
      </div>
      <div className={DESIGN_TABLE}><DataTable density="compact" caption={`Danh sách inverter (${formatNumber(d.inverters.length)} thiết bị) — ${formatDate(d.date.length === 10 ? d.date : date)}`} columns={vendorsOf(d.inverters).length > 1 ? [inverterColumns[0], { key: 'vendor', header: 'Hãng', cell: (i) => vendorShort(i.vendor) }, ...inverterColumns.slice(1)] : inverterColumns} rows={d.inverters} rowKey={(i) => i.deviceId} emptyTitle="Chưa có inverter." /></div>
    </div>
  );
}
