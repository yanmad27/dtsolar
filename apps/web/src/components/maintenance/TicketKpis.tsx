import { AlertTriangle, Check, ClipboardList, Settings } from 'lucide-react';
import type { TicketSummary } from '@dt/shared';
import { ErrorState, StatCard, formatNumber, type StatTone } from '@/core';
import { KPI_FIELDS, kpiDelta } from './ticketLogic';

const VISUAL = { open: { tone: 'green', icon: <ClipboardList size={22} /> }, inProgress: { tone: 'blue', icon: <Settings size={22} /> },
  overdue: { tone: 'red', icon: <AlertTriangle size={22} /> }, completed: { tone: 'green', icon: <Check size={22} /> } } as const satisfies Record<string, { tone: StatTone; icon: React.ReactNode }>;

/** Narrow tiles (drawer open): tighter padding, one-line title and delta. */
const COMPACT = 'gap-2 p-3 [&>span]:h-9 [&>span]:w-9 [&_p]:whitespace-nowrap [&_p:first-child]:text-[13px] [&_div.flex]:text-[11px] [&_div.flex]:leading-tight';

/** Four KPI tiles with change vs the previous window of the same length. "Quá hạn" is inverted (a decrease is green). */
export function TicketKpis({ summary, days, thisWeek, loading, error, onRetry, compact }: {
  compact?: boolean;
  summary: TicketSummary | undefined; days: number;
  /** The window is the default 7 VN days ending org-today: only then the tile is "Hoàn thành tuần này" (the range `completed` is 38 on the demo; `completedThisWeek` is a different, Monday-based figure). */
  thisWeek: boolean; loading: boolean; error?: boolean; onRetry?: () => void;
}) {
  if (error && !summary) return <div className="rounded-card border border-line bg-surface"><ErrorState title="Không thể tải số liệu phiếu bảo trì" onRetry={onRetry} /></div>;
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {KPI_FIELDS.map((k) => {
        const v = VISUAL[k.key];
        const cur = summary?.[k.key] ?? 0;
        const d = summary ? kpiDelta(cur, summary.previous[k.key]) : {};
        const label = k.key === 'completed' && !thisWeek ? 'Hoàn thành trong kỳ' : k.label;
        return (
          <StatCard key={k.key} label={label} value={formatNumber(cur)} tone={v.tone} icon={v.icon} loading={loading && !summary}
            valueDanger={k.key === 'overdue' && cur > 0} invertDelta={k.invert} className={compact ? COMPACT : undefined} {...d} deltaLabel={summary ? `so với ${days} ngày trước` : undefined} />
        );
      })}
    </div>
  );
}
