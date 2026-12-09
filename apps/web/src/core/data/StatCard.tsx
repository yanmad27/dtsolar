import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { cn } from '../cn';
import { formatNumber } from '../format';
import { Badge } from '../ui/Badge';
import { LoadingSkeleton } from '../feedback/states';

export interface StatCardProps {
  label: string;
  value: ReactNode;
  /** Percent change vs previous period; sign decides arrow/color. */
  delta?: number;
  /** Absolute change (e.g. new items); rendered as "+N" + deltaLabel. Independent of the percent `delta`. */
  deltaAbs?: number;
  deltaLabel?: string;
  icon?: ReactNode;
  simulated?: boolean;
  loading?: boolean;
  className?: string;
}

/** KPI card. Pass an already formatted `value` (use formatNumber/formatMWp…). */
export function StatCard({ label, value, delta, deltaAbs, deltaLabel, icon, simulated, loading, className }: StatCardProps) {
  const up = (delta ?? 0) >= 0;
  return (
    <div className={cn('rounded-card border border-line bg-surface p-4 shadow-card', className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted">{label}</p>
        {icon && <span className="text-brand-600" aria-hidden="true">{icon}</span>}
      </div>
      {loading ? <LoadingSkeleton lines={1} className="mt-3" /> : (
        <p className="mt-1 text-2xl font-semibold text-ink">{value}</p>
      )}
      <div className="mt-1 flex items-center gap-2 text-xs">
        {!loading && delta !== undefined && (
          <span className={cn('inline-flex items-center gap-0.5 font-medium', up ? 'text-brand-700' : 'text-sev-high')}>
            {up ? <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />}
            {up ? '+' : '−'}{Math.abs(delta).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%
            {deltaLabel && <span className="ml-1 font-normal text-muted">{deltaLabel}</span>}
          </span>
        )}
        {!loading && delta === undefined && deltaAbs !== undefined && (
          <span className={cn('inline-flex items-center gap-0.5 font-medium', deltaAbs > 0 ? 'text-brand-700' : 'text-muted')}>
            {deltaAbs > 0 ? <><ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />+{formatNumber(deltaAbs)}</> : '—'}
            {deltaLabel && <span className="ml-1 font-normal text-muted">{deltaLabel}</span>}
          </span>
        )}
        {simulated && <Badge tone="warning">mô phỏng</Badge>}
      </div>
    </div>
  );
}
