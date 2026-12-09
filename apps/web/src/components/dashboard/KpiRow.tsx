'use client';
import type { ReactNode } from 'react';
import { AlertTriangle, Users, Zap } from 'lucide-react';
import type { DashboardData } from '@dt/shared';
import { Badge, SolarPanelIcon, cn, formatMWp, formatNumber, formatSigned } from '@/core';

type Tone = 'green' | 'blue' | 'red';
const tile: Record<Tone, string> = { green: 'bg-brand-50 text-brand-600', blue: 'bg-sev-low-bg text-sev-low', red: 'bg-sev-high-bg text-sev-high' };

const pct = (cur: number, prev: number) => (prev > 0 ? ((cur - prev) / prev) * 100 : undefined);

/** `▲ +5 (+4,1%) so với 7 ngày trước`; green when the change is good, red when bad (`invert`: a decrease is good). */
export function KpiDelta({ abs, percent, unit, label, invert }: { abs: number; percent?: number; unit?: string; label?: string; invert?: boolean }) {
  const dir = Math.sign(abs);
  const good = invert ? dir < 0 : dir > 0;
  const digits = unit ? 2 : 0;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs">
      <span className={cn('inline-flex items-center gap-1 whitespace-nowrap font-medium', dir === 0 ? 'text-muted' : good ? 'text-brand-700' : 'text-sev-high')} data-delta={dir > 0 ? 'up' : dir < 0 ? 'down' : 'flat'}>
        {dir !== 0 && <span aria-hidden="true" className="text-[0.65rem] leading-none">{dir > 0 ? '▲' : '▼'}</span>}
        {formatSigned(abs, digits)}{unit ? ` ${unit}` : ''}{percent !== undefined ? ` (${formatSigned(percent, 1)}%)` : ''}
      </span>
      {label && <span className="text-muted">{label}</span>}
    </div>
  );
}

function Kpi({ tone, icon, label, value, danger, simulated, children }: { tone: Tone; icon: ReactNode; label: string; value: string; danger?: boolean; simulated?: boolean; children?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-card border border-line bg-surface p-5 shadow-card">
      <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', tile[tone])} aria-hidden="true">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-ink">{label}</p>
        <p className={cn('mt-0.5 text-[1.75rem] font-bold leading-tight', danger ? 'text-sev-high' : 'text-ink')}>{value}</p>
        {children}
        {simulated && <Badge tone="warning">mô phỏng</Badge>}
      </div>
    </div>
  );
}

/** Four KPI cards with deltas against the previous window (`data.previous`). */
export function KpiRow({ data, simulated, label }: { data: DashboardData; simulated: boolean; label: string }) {
  const { kpis } = data;
  const p = data.previous?.kpis;
  return (
    <div className="grid grid-cols-4 gap-4">
      <Kpi tone="green" icon={<Users size={22} />} label="Tổng khách hàng" value={formatNumber(kpis.customers)} simulated={simulated}>
        {p && <KpiDelta abs={kpis.customers - p.customers} percent={pct(kpis.customers, p.customers)} label={label} />}
      </Kpi>
      <Kpi tone="blue" icon={<SolarPanelIcon />} label="Số công trình" value={formatNumber(kpis.plants)} simulated={simulated}>
        {p && <KpiDelta abs={kpis.plants - p.plants} percent={pct(kpis.plants, p.plants)} />}
      </Kpi>
      <Kpi tone="green" icon={<Zap size={22} />} label="Công suất quản lý" value={formatMWp(kpis.capacityMwp)} simulated={simulated}>
        {p && <KpiDelta abs={Math.round((kpis.capacityMwp - p.capacityMwp) * 100) / 100} percent={pct(kpis.capacityMwp, p.capacityMwp)} unit="MWp" />}
      </Kpi>
      <Kpi tone="red" icon={<AlertTriangle size={22} />} label="Sự cố mở" value={formatNumber(kpis.openIncidents)} danger simulated={simulated}>
        {p && <KpiDelta abs={kpis.openIncidents - p.openIncidents} percent={pct(kpis.openIncidents, p.openIncidents)} invert />}
      </Kpi>
    </div>
  );
}
