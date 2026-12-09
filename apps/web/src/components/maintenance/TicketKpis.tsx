import { AlertTriangle, Check, ClipboardList, Settings } from 'lucide-react';
import type { TicketSummary } from '@dt/shared';
import { StatCard, formatNumber, type StatTone } from '@/core';
import { KPI_FIELDS, kpiDelta } from './ticketLogic';

const VISUAL = { open: { tone: 'green', icon: <ClipboardList size={22} /> }, inProgress: { tone: 'blue', icon: <Settings size={22} /> },
  overdue: { tone: 'red', icon: <AlertTriangle size={22} /> }, completed: { tone: 'green', icon: <Check size={22} /> } } as const satisfies Record<string, { tone: StatTone; icon: React.ReactNode }>;

/** Four KPI tiles with change vs the previous window of the same length. "Quá hạn" is inverted (a decrease is green). */
export function TicketKpis({ summary, days, loading }: { summary: TicketSummary | undefined; days: number; loading: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {KPI_FIELDS.map((k) => {
        const v = VISUAL[k.key];
        const cur = summary?.[k.key] ?? 0;
        const d = summary ? kpiDelta(cur, summary.previous[k.key]) : {};
        const label = k.key === 'completed' && days !== 7 ? 'Hoàn thành trong kỳ' : k.label;
        return (
          <StatCard key={k.key} label={label} value={formatNumber(cur)} tone={v.tone} icon={v.icon} loading={loading && !summary}
            valueDanger={k.key === 'overdue' && cur > 0} invertDelta={k.invert} {...d} deltaLabel={summary ? `so với ${days} ngày trước` : undefined} />
        );
      })}
    </div>
  );
}
