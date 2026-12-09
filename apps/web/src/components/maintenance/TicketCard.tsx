import { Calendar, Check, User } from 'lucide-react';
import type { TicketDto } from '@dt/shared';
import { SolarPanelIcon, StatusBadge, cn } from '@/core';
import { cardDate } from './ticketLogic';

const DATE_COLOR = { normal: 'text-ink', none: 'text-muted', overdue: 'text-sev-high', today: 'text-sev-high', done: 'text-brand-700' } as const;

/** Card face of design 05 (content of the Kanban activation button, so nothing here is interactive). */
export function TicketCard({ ticket: t, today }: { ticket: TicketDto; today: string | null }) {
  const d = cardDate(t, today);
  return (
    <div className="space-y-2 p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-ink">{t.code}</span>
        <StatusBadge kind="severity" value={t.priority} />
      </div>
      <p className="flex items-center gap-2 font-semibold text-ink"><SolarPanelIcon size={16} /><span className="min-w-0 truncate">{t.siteName ?? '–'}</span></p>
      <p className="line-clamp-2 min-h-[2.5rem] text-ink" title={t.issue ?? t.title}>{t.issue || t.title}</p>
      <p className="flex items-center gap-2 text-ink"><User size={16} className="shrink-0 text-muted" aria-hidden /><span className="truncate">{t.assignee?.fullName ?? 'Chưa phân công'}</span></p>
      <p className={cn('flex items-center gap-2 pr-6', DATE_COLOR[d.tone], d.tone === 'overdue' || d.tone === 'today' || d.tone === 'done' ? 'font-medium' : '')} data-date-tone={d.tone}>
        {d.tone === 'done' ? <Check size={16} className="shrink-0" aria-hidden /> : <Calendar size={16} className="shrink-0 text-muted" aria-hidden />}
        <span>{d.text}</span>
      </p>
    </div>
  );
}