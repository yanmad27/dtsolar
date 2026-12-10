import type { ReactNode } from 'react';
import type { CustomerKpi } from '@dt/shared';
import { StatCard, type StatTone, formatNumber } from '@/core';

/** Design-04 KPI tile on the core StatCard (60px solid icon tile, 32px value, "+5 (+4,1%) so với 7 ngày trước"). */
export function KpiTile({ label, kpi, icon, tone, period }: { period?: boolean; label: string; kpi?: CustomerKpi; icon: ReactNode; tone: StatTone }) {
  return (
    <StatCard label={label} value={kpi ? formatNumber(kpi.current) : '—'} tone={tone} icon={icon} tileSize={60} valueSize={32} solidIcon deltaGlyphSize={11}
      className={`${tone === 'blue' ? '[&>span]:!bg-[#e3effc]' : '[&>span]:!bg-[#e7fae5]'} !gap-5 !px-5 !pb-[17.5px] !pt-[11.5px] [&_p:first-of-type]:text-[16.6px] [&_p:first-of-type]:text-ink [&>div>div:last-child]:text-[13.5px]`} deltaAbs={kpi?.delta} delta={kpi?.deltaPct ?? undefined} deltaLabel={period ? 'so với 7 ngày trước' : undefined} />
  );
}
