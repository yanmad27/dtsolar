import { Calendar, Check, User } from 'lucide-react';
import type { TicketDto } from '@dt/shared';
import { SolarPanelIcon, StatusBadge, cn } from '@/core';
import { cardDate } from './ticketLogic';

const DATE_COLOR = { normal: 'text-ink', none: 'text-muted', overdue: 'text-ink', today: 'text-ink', done: 'text-brand-700' } as const;

/** Card face of design 05 (content of the Kanban activation button, so nothing here is interactive). */
export function TicketCard({ ticket: t, today, dense }: { ticket: TicketDto; today: string | null; /** Drawer open: narrow cards, so the chip drops its icon and the code never wraps. */ dense?: boolean }) {
  const d = cardDate(t, today, { todaySuffix: false });
  return (
    <div className={cn("space-y-2 text-sm", dense ? "p-2" : "p-3")}>
      <div className={cn("flex flex-wrap items-center justify-between gap-x-1 gap-y-1", dense && "-mr-[7px]")}>
        <span className={cn("whitespace-nowrap font-bold text-ink", dense && "max-w-full truncate text-[10.5px] tracking-tighter")}>{t.code}</span>
        <StatusBadge kind="severity" value={t.priority} icon size="sm" className={cn("shrink-0", dense && "!max-w-full overflow-hidden !gap-0.5 !px-1 !text-[9px] whitespace-nowrap [&>span>svg]:!h-3 [&>span>svg]:!w-3")} />
      </div>
      <p className="flex items-start gap-2 font-semibold text-ink"><span className="mt-0.5 shrink-0"><SolarPanelIcon size={16} /></span><span className="min-w-0 break-words">{t.siteName ?? '–'}</span></p>
      <p className="min-h-[2.5rem] text-ink" title={t.issue ?? t.title}>{t.issue || t.title}</p>
      <p className="flex items-center gap-2 text-ink"><User size={16} className="shrink-0 text-muted" aria-hidden /><span className="truncate">{t.assignee?.fullName ?? 'Chưa phân công'}</span></p>
      <p className={cn('flex items-center gap-2 pr-6', DATE_COLOR[d.tone], d.tone === 'overdue' || d.tone === 'today' || d.tone === 'done' ? 'font-medium' : '')} data-date-tone={d.tone}>
        {d.tone === 'done' ? <Check size={16} className="shrink-0" aria-hidden /> : <Calendar size={16} className="shrink-0 text-muted" aria-hidden />}
        <span>{d.text}</span>
      </p>
    </div>
  );
}