import type { ReactNode } from 'react';
import { Badge, cn } from '@/core';
import type { Trend } from './format';

const tile = { green: 'bg-brand-100 text-brand-700', blue: 'bg-sev-low-bg text-sev-low', teal: 'bg-teal-100 text-teal-700', red: 'bg-sev-high-bg text-sev-high' } as const;

export interface KpiDelta { trend: Trend; text: string; suffix?: string }
export interface KpiCardProps { label: string; value: string; icon: ReactNode; tone: keyof typeof tile; delta?: KpiDelta | null; note?: string; simulated?: boolean }

/** Design-06 KPI card: icon tile, label, value and one line below (▲/▼ delta with its own unit, or a plain note). Mirrors core StatCard styling. */
export function KpiCard({ label, value, icon, tone, delta, note, simulated }: KpiCardProps) {
  return (
    <div className="@container flex min-w-0 items-start gap-5 rounded-card border border-line bg-surface px-4 py-3.5 shadow-card">
      <span className={cn('flex h-[58px] w-[58px] shrink-0 items-center justify-center rounded-xl', tile[tone])} aria-hidden="true">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-bold text-ink">{label}</p>
        <p title={value} className="-mr-4 mt-0.5 overflow-hidden text-ellipsis whitespace-nowrap font-bold leading-tight tracking-tight text-ink" style={{ fontSize: 'min(32px, 13.6cqw)' }}>{value}</p>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-[15px]">
          {delta && (
            <span data-delta={delta.trend} className={cn('inline-flex items-center gap-1 font-medium @[235px]:whitespace-nowrap', delta.trend === 'up' ? 'text-brand-700' : delta.trend === 'down' ? 'text-sev-high' : 'text-muted')}>
              {delta.trend === 'up' && <span aria-hidden="true" className="text-[11px] leading-none">▲</span>}
              {delta.trend === 'down' && <span aria-hidden="true" className="text-[11px] leading-none">▼</span>}
              {delta.text}
              {delta.suffix && <span className="font-normal text-brand-700">{delta.suffix}</span>}
            </span>
          )}
          {note && <span className={note.startsWith('Ổn định') ? 'font-medium text-brand-700' : note.startsWith('Cao') ? 'font-medium text-sev-high' : 'text-muted'}>{note}</span>}
          {simulated && <Badge tone="warning">mô phỏng</Badge>}
        </div>
      </div>
    </div>
  );
}
