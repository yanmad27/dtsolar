'use client';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CircleCheck, ClipboardList, MessageSquare, Settings } from 'lucide-react';
import { TICKET_STATUS_LABELS, type TicketDto, type TicketStatus, type TicketSummary } from '@dt/shared';
import { ErrorState, Kanban, type KanbanColumn } from '@/core';
import { useTicketColumn } from '@/lib/api/hooks';
import { TicketCard } from './TicketCard';
import { BOARD_COLUMNS } from './ticketLogic';

const ICONS: Record<TicketStatus, ReactNode> = {
  moi_tao: <ClipboardList size={18} />, dang_xu_ly: <Settings size={18} />, cho_khach_xac_nhan: <MessageSquare size={18} />, hoan_thanh: <CircleCheck size={18} />,
};
export const BOARD_PAGE_SIZE = 8;

export interface MaintenanceBoardProps {
  filters: { from: string; to: string; q?: string } | null;
  summary: TicketSummary | undefined;
  today: string | null;
  /** Selected card (D6b-2 drawer / `?ticket=`). */
  selectedId: string | null;
  /** Hook point for D6b-2: open the drawer for a ticket. */
  onOpen: (ticketId: string) => void;
  /** Hook point for D6b-3: the card kebab menu. */
  renderActions?: (t: TicketDto, columnId: string) => ReactNode;
}

/** Column list height so the board ends at the viewport bottom (columns scroll internally); never below 360px. */
function useBoardListHeight(ref: React.RefObject<HTMLDivElement | null>) {
  const [h, setH] = useState<string | undefined>(undefined);
  useLayoutEffect(() => {
    const fit = () => {
      const ul = ref.current?.querySelector('ul');
      const top = ul ? ul.getBoundingClientRect().top + window.scrollY : (ref.current ? ref.current.getBoundingClientRect().top + window.scrollY + 56 : 0);
      setH(`${Math.max(window.innerHeight - top - 24, 360)}px`);
    };
    fit();
    window.addEventListener('resize', fit);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    ro?.observe(document.body);
    return () => { window.removeEventListener('resize', fit); ro?.disconnect(); };
  }, [ref]);
  return h;
}

export function MaintenanceBoard({ filters, summary, today, selectedId, onOpen, renderActions }: MaintenanceBoardProps) {
  const boardRef = useRef<HTMLDivElement>(null);
  const listMaxHeight = useBoardListHeight(boardRef);
  const f = filters ? { ...filters, pageSize: BOARD_PAGE_SIZE } : null;
  const queries = {
    moi_tao: useTicketColumn('moi_tao', f), dang_xu_ly: useTicketColumn('dang_xu_ly', f),
    cho_khach_xac_nhan: useTicketColumn('cho_khach_xac_nhan', f), hoan_thanh: useTicketColumn('hoan_thanh', f),
  };
  const searching = !!filters?.q?.trim();
  const failed = BOARD_COLUMNS.find((c) => queries[c.status].isError && !queries[c.status].data);
  if (failed) return <ErrorState onRetry={() => void queries[failed.status].refetch()} />;
  const columns: KanbanColumn<TicketDto>[] = BOARD_COLUMNS.map(({ status, tone }) => {
    const q = queries[status];
    const items = q.data?.pages.flatMap((p) => p.items) ?? [];
    // Column totals come from the server: `byStatus` for the range, or the column's own total while a search narrows it.
    const count = searching || !summary ? q.data?.pages[0]?.total ?? 0 : summary.byStatus[status];
    return { id: status, title: TICKET_STATUS_LABELS[status], icon: ICONS[status], tone, count, items, hasMore: !!q.hasNextPage, loading: q.isPending && !!f, loadingMore: q.isFetchingNextPage };
  });
  return (
    <div ref={boardRef} className="[&_h3>span:last-child]:overflow-visible [&_h3>span:last-child]:whitespace-normal [&_h3>span:last-child]:leading-tight">
    <Kanban density="compact" listMaxHeight={listMaxHeight} headerVariant="prominent" selectedStyle="thin"
      columns={columns} cardKey={(t) => t.id} selectedId={selectedId} onSelect={(t) => onOpen(t.id)}
      onLoadMore={(id) => queries[id as TicketStatus].fetchNextPage()}
      cardLabel={(t) => `Mở phiếu ${t.code}`} emptyText="Không có phiếu" renderActions={renderActions}
      renderCard={(t) => <TicketCard ticket={t} today={today} dense={!!selectedId} />}
    />
    </div>
  );
}
