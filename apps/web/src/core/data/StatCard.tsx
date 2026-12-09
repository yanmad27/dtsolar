import type { ReactNode } from 'react';
import { cn } from '../cn';
import { formatNumber } from '../format';
import { Badge } from '../ui/Badge';
import { LoadingSkeleton } from '../feedback/states';

export type StatTone = 'green' | 'blue' | 'teal' | 'red' | 'orange';
const tile: Record<StatTone, string> = {
  green: 'bg-brand-100 text-brand-700', blue: 'bg-sev-low-bg text-sev-low', teal: 'bg-teal-100 text-teal-700', red: 'bg-sev-high-bg text-sev-high', orange: 'bg-sev-medium-bg text-sev-medium',
};

export interface StatCardProps {
  label: string;
  value: ReactNode;
  /** Colour of the icon tile. Default green. */
  tone?: StatTone;
  /** Render the value in red (e.g. overdue count). */
  valueDanger?: boolean;
  /** Percent change vs previous period; sign decides arrow/color. */
  delta?: number;
  /** Absolute change. With `delta` renders "+3 (+14,3%)"; alone renders "+N". */
  deltaAbs?: number;
  deltaLabel?: string;
  /** A decrease is good (e.g. "Quá hạn"): swaps the colours, arrow direction is unchanged. */
  invertDelta?: boolean;
  icon?: ReactNode;
  simulated?: boolean;
  loading?: boolean;
  className?: string;
}

/** Signed vi-VN number with explicit `+` and the Unicode minus `−`. */
export function formatSigned(n: number, digits = 0): string {
  const body = formatNumber(Math.abs(n), digits);
  return n > 0 ? `+${body}` : n < 0 ? `−${body}` : body;
}

/** KPI card. Pass an already formatted `value` (use formatNumber/formatMWp…). */
export function StatCard({ label, value, tone = 'green', valueDanger, delta, deltaAbs, deltaLabel, invertDelta, icon, simulated, loading, className }: StatCardProps) {
  const change = delta ?? deltaAbs;
  const dir = change === undefined ? 0 : Math.sign(change);
  const good = invertDelta ? dir < 0 : dir > 0;
  const color = dir === 0 ? 'text-muted' : good ? 'text-brand-700' : 'text-sev-high';
  const parts = [deltaAbs !== undefined ? formatSigned(deltaAbs) : null, delta !== undefined ? `${deltaAbs !== undefined ? '(' : ''}${formatSigned(delta, 1)}%${deltaAbs !== undefined ? ')' : ''}` : null].filter(Boolean).join(' ');
  return (
    <div className={cn('flex items-start gap-3 rounded-card border border-line bg-surface p-5 shadow-card', className)}>
      {icon && <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', tile[tone])} aria-hidden="true">{icon}</span>}
      <div className="min-w-0 flex-1">
        <p className="text-sm text-muted">{label}</p>
        {loading ? <LoadingSkeleton lines={1} className="mt-3" /> : (
          <p className={cn('mt-0.5 text-[1.75rem] font-bold leading-tight', valueDanger ? 'text-sev-high' : 'text-ink')}>{value}</p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {!loading && change !== undefined && (
            <>
              <span className={cn('inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium', color)} data-delta={dir > 0 ? 'up' : dir < 0 ? 'down' : 'flat'}>
                {dir > 0 && <span aria-hidden="true" className="text-[0.65rem] leading-none">▲</span>}
                {dir < 0 && <span aria-hidden="true" className="text-[0.65rem] leading-none">▼</span>}
                {dir === 0 && delta === undefined ? '—' : parts}
              </span>
              {deltaLabel && <span className="min-w-0 text-muted">{deltaLabel}</span>}
            </>
          )}
          {simulated && <Badge tone="warning">mô phỏng</Badge>}
        </div>
      </div>
    </div>
  );
}
