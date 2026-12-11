import { AlertTriangle, Check, ClipboardList, Settings } from 'lucide-react';
import type { TicketSummary } from '@dt/shared';
import { ErrorState, cn, StatCard, formatNumber, type StatTone } from '@/core';
import { KPI_FIELDS, kpiDelta } from './ticketLogic';

/** Narrow tiles (drawer open): tighter padding/icon and a 10px delta so title and "so với 7 ngày trước" fit in full. */
const COMPACT = 'gap-2 p-2.5 [&>span]:h-8 [&>span]:w-8 [&>span>svg]:h-[18px] [&>span>svg]:w-[18px] [&_p:first-child]:overflow-visible [&_p:first-child]:text-[12px] [&_p:first-child]:whitespace-nowrap [&_div[data-delta-line]]:gap-x-1 [&_div[data-delta-line]]:-ml-10 [&_div[data-delta-line]]:overflow-visible [&_div[data-delta-line]]:text-[10px] [&_div[data-delta-line]>span:last-child]:overflow-visible [&_div[data-delta-line]>span:last-child]:text-clip';
const VISUAL = { open: { tone: 'green', icon: <ClipboardList size={22} /> }, inProgress: { tone: 'blue', icon: <Settings size={22} /> },
  overdue: { tone: 'red', icon: <AlertTriangle size={22} /> }, completed: { tone: 'green', icon: <Check size={22} /> } } as const satisfies Record<string, { tone: StatTone; icon: React.ReactNode }>;

/** Four KPI tiles with change vs the previous window of the same length. "Quá hạn" is inverted (a decrease is green). */
export function TicketKpis({ summary, days, thisWeek, loading, error, errorTraceId, onRetry, compact }: { errorTraceId?: string;
  compact?: boolean;
  summary: TicketSummary | undefined; days: number;
  /** The window is the default 7 VN days ending org-today: only then the tile is "Hoàn thành tuần này" (the range `completed` is 38 on the demo; `completedThisWeek` is a different, Monday-based figure). */
  thisWeek: boolean; loading: boolean; error?: boolean; onRetry?: () => void;
}) {
  if (error && !summary) return <div className="rounded-card border border-line bg-surface"><ErrorState title="Không thể tải số liệu phiếu bảo trì" traceId={errorTraceId} onRetry={onRetry} /></div>;
  return (
    <div className={`grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 ${compact ? 'gap-2.5' : 'gap-4'}`}>
      {KPI_FIELDS.map((k) => {
        const v = VISUAL[k.key];
        const cur = summary?.[k.key] ?? 0;
        const d = summary ? kpiDelta(cur, summary.previous[k.key]) : {};
        const label = k.key === 'completed' && !thisWeek ? 'Hoàn thành trong kỳ' : k.label;
        return (
          <StatCard key={k.key} label={label} value={formatNumber(cur)} tone={v.tone} icon={v.icon} loading={loading && !summary}
            valueDanger={k.key === 'overdue' && cur > 0} invertDelta={k.invert} density={compact ? 'compact' : undefined} className={cn('[&_p:first-child]:font-bold [&_p:first-child]:text-ink', compact && COMPACT)} {...d} deltaLabel={summary ? `so với ${days} ngày trước` : undefined} />
        );
      })}
    </div>
  );
}
