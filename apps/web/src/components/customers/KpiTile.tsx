import type { ReactNode } from 'react';
import type { CustomerKpi } from '@dt/shared';
import { StatCard, cn, formatNumber, formatSigned, type StatTone } from '@/core';

/** Direction comes from the ABSOLUTE change (a rounded 0,0% with +1 is still "up"); an absolute zero renders "0". */
export function kpiDeltaView(kpi: Pick<CustomerKpi, 'delta' | 'deltaPct'>): { dir: 'up' | 'down' | 'flat'; text: string } {
  const sign = Math.sign(kpi.delta);
  const pct = kpi.deltaPct != null ? ` (${formatSigned(kpi.deltaPct, 1)}%)` : '';
  return { dir: sign > 0 ? 'up' : sign < 0 ? 'down' : 'flat', text: `${formatSigned(kpi.delta)}${pct}` };
}

/** Design-04 KPI tile on the core StatCard (60px solid icon tile, 32px value). The delta line is feature-local so its meaning is unchanged. */
export function KpiTile({ label, kpi, created, createdNoun, icon, tone, period }: { period?: boolean; /** Qualifier of this tile's own filter, e.g. "doanh nghiệp": keeps the creations line unambiguous per tile. */ createdNoun?: string; /** Customers created in the last 7 days (summary.newLast7Days): creations only, unlike the delta. */ created?: number; label: string; kpi?: CustomerKpi; icon: ReactNode; tone: StatTone }) {
  const d = kpi ? kpiDeltaView(kpi) : null;
  const color = d?.dir === 'down' ? 'text-sev-high' : d?.dir === 'up' ? 'text-brand-700' : 'text-muted';
  const value = (
    <>
      {kpi ? formatNumber(kpi.current) : '—'}
      {d && (
        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0 whitespace-normal min-[1420px]:flex-nowrap min-[1420px]:whitespace-nowrap text-[13.5px] font-normal leading-4">
          <span className={cn('whitespace-nowrap font-medium', color)} data-delta={d.dir}>
            {d.dir === 'up' && <span aria-hidden="true" className="text-[11px]">▲ </span>}{d.dir === 'down' && <span aria-hidden="true" className="text-[11px]">▼ </span>}{d.text}
          </span>
          {period && <span className="text-muted">so với 7 ngày trước</span>}
        </span>
      )}
      {created !== undefined && <span className="mt-0.5 block text-[12px] font-normal leading-4 text-muted">{formatNumber(created)} khách hàng{createdNoun ? ` ${createdNoun}` : ''} tạo mới trong 7 ngày qua</span>}
    </>
  );
  return (
    <StatCard label={label} value={value} tone={tone} icon={icon} tileSize={60} valueSize={32} solidIcon
      className={`${tone === 'blue' ? '[&>span]:!bg-[#e3effc]' : '[&>span]:!bg-[#e7fae5]'} !gap-5 !px-5 !pb-[14.5px] !pt-[11.5px] [&_p:first-of-type]:text-[16.6px] [&_p:first-of-type]:text-ink`} />
  );
}
