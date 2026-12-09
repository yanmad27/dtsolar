import type { ReactNode } from 'react';
import type { CustomerKpi } from '@dt/shared';
import { cn, formatNumber, formatSigned } from '@/core';

/** Design-04 KPI card: large value and a "▲ +5 (+4,1%) so với 7 ngày trước" line (green ▲ / red ▼). */
export function KpiCard({ label, kpi, icon, tone, period }: { period?: boolean; label: string; kpi?: CustomerKpi; icon: ReactNode; tone: string }) {
  const dir = kpi ? Math.sign(kpi.delta) : 0;
  const color = dir < 0 ? 'text-sev-high' : dir > 0 ? 'text-brand-700' : 'text-muted';
  const pct = kpi?.deltaPct != null ? ` (${formatSigned(kpi.deltaPct, 1)}%)` : '';
  return (
    <div className="flex items-center gap-4 rounded-card border border-line-card bg-surface px-5 py-[18px] shadow-card">
      <span className={cn('flex h-14 w-14 shrink-0 items-center justify-center rounded-xl', tone)} aria-hidden="true">{icon}</span>
      <div className="min-w-0">
        <p className="text-base text-ink">{label}</p>
        <p className="text-4xl font-bold leading-tight text-ink">{kpi ? formatNumber(kpi.current) : '—'}</p>
        {kpi && (
          <p className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap text-[15px]">
            <span className={cn('font-semibold', color)} data-delta={dir > 0 ? 'up' : dir < 0 ? 'down' : 'flat'}>
              {dir > 0 && <span aria-hidden="true">▲ </span>}{dir < 0 && <span aria-hidden="true">▼ </span>}{formatSigned(kpi.delta)}{pct}
            </span>
            {period && <span className="text-muted">so với 7 ngày trước</span>}
          </p>
        )}
      </div>
    </div>
  );
}
