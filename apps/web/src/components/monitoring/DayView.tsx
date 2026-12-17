'use client';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, BarChart3, CheckCircle2, Clock, CloudSun, Droplets, Info, Layers, Keyboard, Thermometer, Wind, XCircle, Sun, Zap } from 'lucide-react';
import type { SiteDaySummaryDto, SiteDeviceDto, SiteEventDto, MonitoringEventSeverity, DeviceHealth } from '@dt/shared';
import { AreaChart, Badge, Card, DataTable, EmptyState, ErrorState, LoadingSkeleton, Timeline, formatNumber, type Column, type TimelineItem } from '@/core';
import { KpiCard, type KpiDelta } from './KpiCard';
import { CARD_TIGHT, DESIGN_CHART, DESIGN_TIMELINE, DESIGN_TABLE, NUM_COL, STATUS_CHIP, STATUS_CHIP_TONE } from './designTable';
import { dayAxis, powerUnitOf, toUnit } from './axis';
import { DASH, eventDate, eventTime, fmtEnergyU, fmtPct, fmtPowerU, shortDay, signed, splitLabel, tempNote, trendOf, vendorShort, vendorsOf } from './format';

type Tone = NonNullable<TimelineItem['tone']>;
const SEVERITY: Record<MonitoringEventSeverity, { tone: Tone; icon: typeof CheckCircle2; color: string }> = {
  ok: { tone: 'success', icon: CheckCircle2, color: 'fill-brand-600 text-white' },
  info: { tone: 'neutral', icon: Info, color: 'text-sev-low' },
  warning: { tone: 'warning', icon: AlertTriangle, color: 'text-sev-medium' },
  critical: { tone: 'danger', icon: XCircle, color: 'text-sev-high' },
};

/** Timeline items for site events (shared by the card and the full list). */
export function isBoxedEvent(severity: MonitoringEventSeverity, index: number): boolean {
  return index === 0 || severity === 'warning' || severity === 'critical';
}

export function eventItems(events: SiteEventDto[]): TimelineItem[] {
  return events.map((e, i) => {
    const s = SEVERITY[e.severity];
    const Icon = s.icon;
    return {
      id: `${e.at}-${e.type}-${i}`, date: eventDate(e.at), time: eventTime(e.at), tone: s.tone,
      title: <span data-boxed={isBoxedEvent(e.severity, i)} className="flex items-center gap-2"><Icon size={22} className={s.color} aria-hidden />{e.title}</span>,
      body: typeof e.detail === 'string' ? e.detail.replace(/(\d) (°C|MWp|kWp|MWh|kWh|kW|MW|%|W\/m²|phút|ngày|giờ)/g, '$1\u00a0$2') : e.detail,
    };
  });
}

export function powerDelta(p: SiteDaySummaryDto['power'], small = false): KpiDelta | null {
  if (p.delta === null) return null;
  return { trend: trendOf(p.delta), text: `${signed(small ? p.delta : p.delta / 1000)} ${small ? 'kW' : 'MWp'}${p.deltaPct !== null ? ` (${signed(p.deltaPct)}%)` : ''}` };
}
export function energyDelta(e: SiteDaySummaryDto['energy']): KpiDelta | null {
  if (e.deltaPct === null) return null;
  return { trend: trendOf(e.deltaPct), text: `${signed(e.deltaPct)}%`, suffix: e.deltaLabel };
}
export function prDelta(pr: SiteDaySummaryDto['pr']): KpiDelta | null {
  if (pr.deltaPoints === null) return null;
  return { trend: trendOf(pr.deltaPoints), text: `${signed(pr.deltaPoints)} điểm %` };
}

/** Solid three-bar glyph of the design-06 "Sản lượng hôm nay" tile. */
function BarsGlyph() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <rect x="3" y="12" width="5" height="9" rx="1.2" /><rect x="9.5" y="3" width="5" height="18" rx="1.2" /><rect x="16" y="8" width="5" height="13" rx="1.2" />
    </svg>
  );
}

/** `date` is the selected day (ISO); omitted or equal to the org's today means the live view. */
export function DayKpis({ d, demo, date }: { d: SiteDaySummaryDto; demo: boolean; date?: string }) {
  const past = !!date && date !== d.today;
  const sim = !demo && d.simulated;
  const small = powerUnitOf(d.capacityKwp.value) === 'kW';
  return (
    <div className="grid grid-cols-2 gap-5 min-[1400px]:grid-cols-4">
      <KpiCard label="Công suất hiện tại" value={fmtPowerU(d.power.value, small)} icon={<Zap size={28} fill="currentColor" />} tone="green" delta={past ? null : powerDelta(d.power, small)} note={past ? 'Chỉ áp dụng cho hôm nay' : undefined} simulated={sim} />
      <KpiCard label={past ? `Sản lượng ngày ${shortDay(date)}` : 'Sản lượng hôm nay'} value={fmtEnergyU(d.energy.value, small)} icon={<BarsGlyph />} tone="blue" delta={energyDelta(d.energy)} simulated={sim} />
      <KpiCard label="PR" value={fmtPct(d.pr.percent)} icon={<Layers size={28} fill="currentColor" fillOpacity={0.3} />} tone="teal" delta={prDelta(d.pr)} simulated={sim} />
      <KpiCard label="Nhiệt độ inverter" value={d.inverterTemp.meanC === null ? DASH : `${formatNumber(d.inverterTemp.meanC, 1)} °C`} icon={<Thermometer size={28} fill="currentColor" fillOpacity={0.35} />} tone="red" note={tempNote(d.inverterTemp.meanC)} simulated={sim} />
    </div>
  );
}

/** Tooltip row text: "label: value unit"; a missing value keeps the core dash placeholder ("PR: – %"). */
export const dayTipFormat = (unit: string) => (v: unknown, name: string): string => {
  const u = name === 'PR' ? '%' : unit;
  const n = v === null || v === undefined || v === '' ? Number.NaN : Number(v);
  return `${name}: ${Number.isFinite(n) ? formatNumber(n, n % 1 === 0 ? 0 : 1) : '–'} ${u}`;
};

export function DayCurveCard({ d, demo }: { d: SiteDaySummaryDto; demo: boolean }) {
  const unit = powerUnitOf(d.capacityKwp.value);
  const rows = d.curve.points.map((p) => ({ label: p.label, power: toUnit(p.powerKw, unit), pr: p.prPercent }));
  const axis = dayAxis(Math.max(0, ...rows.map((r) => r.power)), toUnit(d.capacityKwp.value, unit), unit);
  const c = d.curve;
  return (
    <Card className={CARD_TIGHT}
      title={<>Đường cong sản lượng trong ngày <Info size={16} className="text-muted" aria-label="Công suất theo giờ của công trình" /></>}
      icon={<BarChart3 size={20} />} badge={demo || !d.simulated ? undefined : <Badge tone="warning">mô phỏng</Badge>}
      actions={(
        <div className="text-right text-sm">
          <div>Tổng: <b className="text-base">{fmtEnergyU(c.totalKwh, unit === 'kW')}</b></div>
          {c.deltaPct !== null && <div className="text-muted"><span className={c.deltaPct >= 0 ? 'text-brand-700' : 'text-sev-high'}>{c.deltaPct >= 0 ? '▲' : '▼'} {signed(c.deltaPct)}%</span> so với {shortDay(c.compareDate)}</div>}
        </div>
      )}
    >
      {rows.length === 0 ? <EmptyState title="Chưa có dữ liệu" description="Ngày này chưa có dữ liệu vận hành." /> : (
        <div role="group" aria-label="Đường cong công suất trong ngày" className={`${DESIGN_CHART} -mt-2`}>
          <AreaChart title="" data={rows} xKey="label" series={{ key: 'power', label: 'Công suất', color: '#0db80d' }} yAxisTitle={`Công suất (${unit})`} valueUnit={unit} markers height={217} yTickStep={axis.yTickStep} yMax={axis.yMax} yAxisTitleSize={13} tooltipRich tooltipBold tooltipPlacement="right" lineWidth={2.5} areaFill={['#a2e99a', '#e4f9e0']} crosshair="dashed" gridVertical gridStyle="solid" gridColor="#eef1f4" tickSize={14} tickColor="#1f2430" tickLines={false} axisColor="#dce0e3" axisTitleColor="#1f2430" axisTitleSize={13} tooltipFormatter={dayTipFormat(unit)}
            tooltipExtra={[{ key: 'pr', label: 'PR', unit: '%', color: '#d0d3dc' }]} markerRadius={3.5} />
          <p className="mt-1 flex items-center justify-center gap-2 text-sm text-brand-700"><span aria-hidden className="inline-flex items-center"><span className="h-0.5 w-4 bg-brand-600" /><span className="-mx-1 size-2.5 rounded-full border-2 border-brand-600 bg-white" /><span className="h-0.5 w-4 bg-brand-600" /></span>Công suất ({unit})</p>
        </div>
      )}
    </Card>
  );
}

/** Original colour sun-and-cloud illustration approximating design 06 (inline SVG, no external asset). */
function WeatherArt() {
  return (
    <svg width="72" height="64" viewBox="0 0 72 64" aria-hidden="true">
      <g stroke="#fbd03f" strokeWidth="3.5" strokeLinecap="round"><path d="M44 4v6M62 12l-4 4M69 30h-6M26 12l4 4M62 48l-4-4" /></g>
      <circle cx="46" cy="28" r="14" fill="#fcd83b" />
      <path d="M16 56a11 11 0 0 1-1-22 14 14 0 0 1 26 3 9 9 0 0 1 2 19z" fill="#add5f3" /><path d="M16 56a11 11 0 0 1-1-22 14 14 0 0 1 12-3c-8 3-10 14-5 25z" fill="#d0e6fa" />
    </svg>
  );
}

export function WeatherCard({ w, demo }: { w: SiteDaySummaryDto['weather']; demo: boolean }) {
  return (
    <Card title="Thời tiết tại công trình" icon={<CloudSun size={22} />} badge={demo || !w?.simulated ? undefined : <Badge tone="warning">mô phỏng</Badge>}>
      {!w ? <EmptyState title="Chưa có dữ liệu thời tiết" /> : (
        <div className="flex items-center gap-4">
          <div className="flex shrink-0 items-center gap-2">
            <WeatherArt />
            <div><p className="text-3xl font-bold text-ink">{formatNumber(w.temperatureC, 0)} °C</p><p className="text-muted">{w.condition}</p></div>
          </div>
          <dl className="m-0 min-w-0 flex-1 space-y-2 whitespace-nowrap border-l border-line pl-3 text-sm">
            <Row icon={<Droplets size={16} />} label="Độ ẩm" value={`${formatNumber(w.humidityPercent, 0)} %`} />
            <Row icon={<Wind size={16} />} label="Gió" value={`${formatNumber(w.windMs, 1)} m/s${w.windDirection ? ` (${w.windDirection})` : ''}`} />
            <Row icon={<Sun size={16} />} label="Bức xạ" value={<>{formatNumber(w.irradianceWm2, 0)} W/m<sup>2</sup></>} />
          </dl>
        </div>
      )}
    </Card>
  );
}
const Row = ({ icon, label, value }: { icon: React.ReactNode; label: string; value: React.ReactNode }) => (
  <div className="flex items-center justify-between gap-2"><dt className="flex items-center gap-2 text-ink"><span className="text-muted" aria-hidden>{icon}</span>{label}</dt><dd className="m-0 font-medium">{value}</dd></div>
);

export function EventsCard({ siteId, events, date, loading, error, errorTraceId, onRetry }: { siteId: string; events: SiteEventDto[]; date: string; loading?: boolean; error?: boolean; errorTraceId?: string; onRetry?: () => void }) {
  return (
    <Card className={CARD_TIGHT} headerDivider title="Sự kiện gần đây" icon={<Clock size={22} />}
      actions={<Link href={`/sites/${siteId}/monitoring/events${date ? `?date=${date}` : ''}`} className="inline-flex items-center gap-1 text-sm font-medium text-[#0c4050] hover:underline">Xem tất cả <ArrowRight size={14} aria-hidden /></Link>}>
      {loading ? <LoadingSkeleton lines={4} /> : error ? <ErrorState message="Không tải được sự kiện." traceId={errorTraceId} onRetry={onRetry} /> : events.length === 0 ? <EmptyState title="Chưa có sự kiện" /> : <div className={DESIGN_TIMELINE}><Timeline ringDots items={eventItems(events)} /></div>}
    </Card>
  );
}

const HEALTH: Record<DeviceHealth, { label: string; tone: 'success' | 'warning' | 'danger'; icon: typeof CheckCircle2 }> = {
  healthy: { label: 'Khỏe mạnh', tone: 'success', icon: CheckCircle2 },
  minor_warning: { label: 'Cảnh báo nhẹ', tone: 'warning', icon: AlertTriangle },
  offline: { label: 'Mất kết nối', tone: 'danger', icon: XCircle },
};
const num = (v: number | null) => (v === null ? DASH : formatNumber(v, 1));
const baseColumns: Column<SiteDeviceDto>[] = [
  { key: 'label', header: 'Thiết bị (String/Inverter)', cell: (i) => { const l = splitLabel(i.label, i.code); return <span className="inline-flex items-center gap-2"><Keyboard size={22} className="text-ink" aria-hidden /><span><b>{l.code}</b> {l.rest}</span></span>; } },
  { key: 'health', header: 'Trạng thái', cell: (i) => { const h = HEALTH[i.health]; const Icon = h.icon; return <Badge tone={h.tone} className={`${STATUS_CHIP} ${STATUS_CHIP_TONE[h.tone] ?? ''}`}><Icon size={16} strokeWidth={3} aria-hidden /> {h.label}</Badge>; } },
  { key: 'voltageV', header: 'Điện áp (V)', className: NUM_COL, cell: (i) => num(i.voltageV) },
  { key: 'currentA', header: 'Dòng điện (A)', className: NUM_COL, cell: (i) => num(i.currentA) },
  { key: 'temperatureC', header: 'Nhiệt độ (°C)', className: NUM_COL, cell: (i) => num(i.temperatureC) },
];

const vendorColumn: Column<SiteDeviceDto> = { key: 'vendor', header: 'Hãng', cell: (i) => vendorShort(i.vendor) };
/** Design 06 has no vendor column: it is added only when the shown devices span several vendors. */
export const deviceColumnsFor = (devices: SiteDeviceDto[]): Column<SiteDeviceDto>[] => (vendorsOf(devices).length > 1 ? [baseColumns[0], vendorColumn, ...baseColumns.slice(1)] : baseColumns);
export const deviceColumns = baseColumns;

export function DevicesCard({ siteId, devices, total, loading, error, errorTraceId, onRetry }: { siteId: string; devices: SiteDeviceDto[]; total: number; loading: boolean; error?: boolean; errorTraceId?: string; onRetry?: () => void }) {
  return (
    <Card className="!py-4" title={<>Danh sách inverter <span className="font-normal">({formatNumber(devices.length)} thiết bị tiêu biểu)</span></>} icon={<Layers size={22} />}
      actions={<Link href={`/sites/${siteId}/monitoring/devices`} aria-label={`Xem chi tiết ${total} thiết bị`} className="inline-flex items-center gap-1 text-sm font-medium text-[#0c4050] hover:underline">Xem chi tiết <ArrowRight size={14} aria-hidden /></Link>}>
      <div className={DESIGN_TABLE}>
        <DataTable caption="Danh sách inverter" density="compact" columns={deviceColumnsFor(devices)} rows={devices} rowKey={(i) => i.id} loading={loading} error={error ? 'Không tải được danh sách inverter.' : undefined} errorTraceId={errorTraceId} onRetry={onRetry} emptyTitle="Chưa có inverter." />
      </div>
    </Card>
  );
}
