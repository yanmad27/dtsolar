'use client';
import { use, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Droplets, Gauge, MapPin, RefreshCw, Sun, Thermometer, Wind, Zap, BarChart3 } from 'lucide-react';
import { CONNECTOR_VENDOR_LABELS, MONITORING_RANGES, MonitoringPermission, type ConnectorVendor, type MonitoringInverter, type MonitoringRange } from '@dt/shared';
import {
  Badge, BarChart, Button, Can, Card, ComboChart, DataTable, DatePicker, EmptyState, ErrorState, LinkButton, LoadingSkeleton, PageHeader, StatCard, StatusBadge, Tabs, Text,
  formatDate, formatMWp, formatNumber, useToast, type Column,
} from '@/core';
import { HttpError } from '@/lib/api/client';
import { useSimulateTelemetry, useSiteMonitoring } from '@/lib/api/hooks';
import { CHART_TITLES, EMPTY, INVERTER_STATUS, RANGE_LABELS, fmt, fmtDelta, fmtEnergy, shiftDate, toChartRows } from './helpers';

const eventTone = { info: 'info', warning: 'warning', success: 'success' } as const;
const formatTime = (iso: string) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });

const inverterColumns: Column<MonitoringInverter>[] = [
  { key: 'code', header: 'Thiết bị', cell: (i) => <><b>{i.code}</b>{i.model ? <small> ({i.model})</small> : null}</> },
  { key: 'status', header: 'Trạng thái', cell: (i) => <Badge tone={INVERTER_STATUS[i.status].tone}>{INVERTER_STATUS[i.status].label}</Badge> },
  { key: 'voltageV', header: 'Điện áp (V)', align: 'right', cell: (i) => (i.voltageV === null ? EMPTY : formatNumber(i.voltageV, 1)) },
  { key: 'currentA', header: 'Dòng điện (A)', align: 'right', cell: (i) => (i.currentA === null ? EMPTY : formatNumber(i.currentA, 1)) },
  { key: 'temperatureC', header: 'Nhiệt độ (°C)', align: 'right', cell: (i) => (i.temperatureC === null ? EMPTY : formatNumber(i.temperatureC, 1)) },
  { key: 'energyKwh', header: 'Sản lượng', align: 'right', cell: (i) => fmtEnergy(i.energyKwh) },
];

export default function SiteMonitoringPage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = use(params);
  const [range, setRange] = useState<MonitoringRange>('day');
  const [date, setDate] = useState('');
  const { toast } = useToast();
  const q = useSiteMonitoring(siteId, range, date);
  const simulate = useSimulateTelemetry(siteId);

  if (q.error instanceof HttpError && q.error.status === 404) {
    return <EmptyState title="Không tìm thấy công trình" description="Công trình không tồn tại hoặc bạn không có quyền truy cập." action={<LinkButton href="/monitoring">Về danh sách giám sát</LinkButton>} />;
  }
  if (q.isPending) return <LoadingSkeleton lines={6} />;
  if (q.error || !q.data) return <ErrorState message="Không tải được dữ liệu giám sát." onRetry={() => void q.refetch()} />;

  const d = q.data;
  const pickerValue = date || d.today;
  const k = d.kpis;
  const isDay = range === 'day';
  const rearm = () =>
    simulate.mutate(undefined, {
      onSuccess: () => toast({ title: 'Đã tạo lại kịch bản sụt giảm', description: 'Dữ liệu mô phỏng đang được cập nhật.', tone: 'success' }),
      onError: (e) => toast({ title: 'Không thể tạo lại kịch bản', description: e.message, tone: 'error' }),
    });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Giám sát công trình"
        actions={
          <div className="flex items-end gap-2">
            <Button variant="secondary" aria-label="Kỳ trước" onClick={() => setDate(shiftDate(pickerValue, range, -1))}><ChevronLeft size={16} /></Button>
            <DatePicker id="monitoring-date" label="Ngày" value={pickerValue} onChange={(v) => v && setDate(v)} />
            <Button variant="secondary" aria-label="Kỳ sau" onClick={() => setDate(shiftDate(pickerValue, range, 1))}><ChevronRight size={16} /></Button>
          </div>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <LinkButton href="/monitoring" variant="ghost" size="sm"><ArrowLeft size={16} /> Danh sách</LinkButton>
          <b className="text-lg">{d.site.name}</b>
          {d.site.province && <Badge tone="neutral"><MapPin size={12} /> {d.site.province}</Badge>}
          <Badge tone="neutral"><Zap size={12} /> {d.site.capacityKwp >= 1000 ? formatMWp(d.site.capacityKwp / 1000) : `${formatNumber(d.site.capacityKwp, 2)} kWp`}</Badge>
          {d.site.connectorVendor && <Badge tone="info">Inverter: {CONNECTOR_VENDOR_LABELS[d.site.connectorVendor as ConnectorVendor] ?? d.site.connectorVendor}</Badge>}
          <StatusBadge kind="site" value={d.site.status} />
          {d.simulated && <Badge tone="warning">mô phỏng</Badge>}
          <div className="ml-auto flex items-center gap-2">
            {d.generating && <Badge tone="info" aria-live="polite">Đang tạo dữ liệu mô phỏng…</Badge>}
            <Can permission={MonitoringPermission.SIMULATE}>
              <Button size="sm" variant="secondary" loading={simulate.isPending} onClick={rearm}><RefreshCw size={14} /> Tạo lại kịch bản sụt giảm</Button>
            </Can>
          </div>
        </div>
      </Card>

      <Tabs label="Khoảng thời gian" value={range} onChange={(v) => setRange(v as MonitoringRange)} items={MONITORING_RANGES.map((r) => ({ id: r, label: RANGE_LABELS[r] }))} />

      <div className="grid grid-cols-4 gap-4">
        <StatCard label="Công suất hiện tại" value={fmt(k.currentPowerKw, 'kW')} icon={<Zap size={18} />} simulated />
        <StatCard label={isDay ? 'Sản lượng trong ngày' : `Sản lượng ${RANGE_LABELS[range].toLowerCase()}`} value={fmtEnergy(k.energyKwh)} delta={k.energyChangePercent ?? undefined} icon={<BarChart3 size={18} />} simulated />
        <StatCard label="PR" value={fmt(k.prPercent, '%')} deltaAbs={k.prChangePoints ?? undefined} deltaLabel="điểm %" icon={<Gauge size={18} />} simulated />
        <StatCard label="Nhiệt độ inverter" value={fmt(k.inverterTempC, '°C')} icon={<Thermometer size={18} />} simulated />
      </div>

      <div className="grid grid-cols-3 gap-4">
        <div className="col-span-2">
          <Card badge={<Badge tone="warning">mô phỏng</Badge>}
            actions={<Text variant="muted">Tổng: {fmtEnergy(k.energyKwh)} {fmtDelta(k.energyChangePercent) && `(${fmtDelta(k.energyChangePercent)})`}</Text>}>
            {!d.hasData ? (
              <EmptyState title={d.generating ? 'Đang tạo dữ liệu mô phỏng…' : 'Chưa có dữ liệu'} description={d.generating ? 'Dữ liệu sẽ hiển thị ngay khi tạo xong.' : 'Kỳ này chưa có dữ liệu vận hành.'} />
            ) : isDay ? (
              <ComboChart data={toChartRows(d.points)} xKey="label" title={CHART_TITLES.day} barUnit="W/m²" lineUnit="kW" height={300}
                bars={[{ key: 'irradianceWm2', label: 'Bức xạ (W/m²)', color: '#fcd34d' }]} lines={[{ key: 'powerKw', label: 'Công suất (kW)' }]} />
            ) : (
              <BarChart data={toChartRows(d.points)} xKey="label" title={CHART_TITLES[range]} unit="kWh" height={300} series={[{ key: 'energyKwh', label: 'Sản lượng (kWh)' }]} />
            )}
          </Card>
        </div>
        <div className="space-y-4">
          <Card title="Thời tiết tại công trình" badge={<Badge tone="warning">mô phỏng</Badge>}>
            {d.weather ? (
              <div className="space-y-1 text-sm">
                <Text variant="headline">{formatNumber(d.weather.temperatureC, 1)} °C · {d.weather.condition}</Text>
                <Text><Droplets size={14} className="inline" /> Độ ẩm: {formatNumber(d.weather.humidityPercent, 0)} %</Text>
                <Text><Wind size={14} className="inline" /> Gió: {formatNumber(d.weather.windMs, 1)} m/s</Text>
                <Text><Sun size={14} className="inline" /> Bức xạ: {formatNumber(d.weather.irradianceWm2, 0)} W/m²</Text>
                <Text variant="muted">Cập nhật {formatTime(d.weather.at)}</Text>
              </div>
            ) : <EmptyState title="Chưa có dữ liệu thời tiết" />}
          </Card>
          <Card title="Sự kiện gần đây">
            {d.events.length === 0 ? <EmptyState title="Chưa có sự kiện" /> : (
              <ul className="space-y-2">
                {d.events.map((e) => (
                  <li key={`${e.at}-${e.type}-${e.title}`} className="text-sm">
                    <div className="flex items-center gap-2"><Badge tone={eventTone[e.severity]}>{e.title}</Badge><Text variant="muted">{formatTime(e.at)}</Text></div>
                    <Text>{e.detail}</Text>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <DataTable caption={`Danh sách inverter (${formatNumber(d.inverters.length)} thiết bị) — ${formatDate(d.date.length === 10 ? d.date : pickerValue)}`} columns={inverterColumns} rows={d.inverters} rowKey={(i) => i.deviceId} emptyTitle="Chưa có inverter." />
    </div>
  );
}
