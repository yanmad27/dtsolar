'use client';
import { useState } from 'react';
import type { TicketDto } from '@dt/shared';
import { DataTable, StatusBadge, type Column, type SortState } from '@/core';
import { useTicketList } from '@/lib/api/hooks';
import { cardDate } from './ticketLogic';
import { traceIdOf } from '@/lib/api/errors';
import { SiteNameLink } from '@/components/siteLinks';

const PAGE_SIZES = [10, 20, 50] as const;
const SORT_KEYS = { code: 'code', dueDate: 'dueDate', updatedAt: 'updatedAt', createdAt: 'createdAt' } as const;
type SortKey = keyof typeof SORT_KEYS;
const DATE_COLOR = { overdue: 'text-sev-high', today: 'text-sev-high', done: 'text-brand-700', normal: '', none: 'text-muted' } as const;

/** Server-paged list view: sorting, rows per page and paging all go to GET /tickets. */
export function MaintenanceList({ filters, today, selectedId, onOpen }: {
  filters: { from: string; to: string; q?: string; siteId?: string } | null; today: string | null; selectedId: string | null; onOpen: (ticketId: string) => void;
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0]);
  const [sort, setSort] = useState<SortState | null>({ key: 'updatedAt', dir: 'desc' });
  // A new range/search starts at page 1.
  const scope = `${filters?.from}|${filters?.to}|${filters?.q ?? ''}|${filters?.siteId ?? ''}`;
  const [seen, setSeen] = useState(scope);
  if (seen !== scope) { setSeen(scope); setPage(1); }
  const q = useTicketList(filters && { ...filters, page, pageSize, sort: sort ? SORT_KEYS[sort.key as SortKey] : undefined, order: sort?.dir });
  const columns: Column<TicketDto>[] = [
    { key: 'code', header: 'Mã phiếu', sortable: true, cell: (t) => <b className={t.id === selectedId ? 'text-brand-700' : undefined}>{t.code}</b> },
    { key: 'site', header: 'Công trình', cell: (t) => <SiteNameLink siteId={t.siteId} name={t.siteName} stopPropagation /> },
    { key: 'issue', header: 'Vấn đề', cell: (t) => <span className="line-clamp-2" title={t.issue ?? t.title}>{t.issue || t.title}</span> },
    { key: 'priority', header: 'Ưu tiên', cell: (t) => <StatusBadge kind="severity" value={t.priority} /> },
    { key: 'status', header: 'Trạng thái', cell: (t) => <StatusBadge kind="ticket" value={t.status} /> },
    { key: 'assignee', header: 'Người phụ trách', cell: (t) => t.assignee?.fullName ?? 'Chưa phân công' },
    { key: 'dueDate', header: 'Hạn xử lý', sortable: true, cell: (t) => { const d = cardDate(t, today); return <span className={DATE_COLOR[d.tone]}>{d.text}</span>; } },
    { key: 'updatedAt', header: 'Cập nhật', sortable: true, cell: (t) => new Date(t.updatedAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' }) },
  ];
  return (
    <DataTable<TicketDto>
      caption="Danh sách phiếu bảo trì" density="compact" columns={columns} rows={q.data?.items ?? []} rowKey={(t) => t.id}
      loading={q.isPending && !!filters} error={q.isError && !q.data} errorTraceId={traceIdOf(q.error)} onRetry={() => void q.refetch()}
      emptyTitle={filters?.q ? 'Không có dữ liệu phù hợp' : 'Chưa có phiếu bảo trì'}
      emptyDescription={filters?.q ? 'Không có phiếu nào khớp từ khóa tìm kiếm.' : 'Không có phiếu nào trong khoảng thời gian đã chọn.'}
      total={q.data?.total ?? 0} page={page} onPageChange={setPage} pageSize={pageSize} onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
      pageSizeOptions={PAGE_SIZES} sort={sort} onSortChange={(s) => { setSort(s); setPage(1); }} onRowClick={(t) => onOpen(t.id)} noun="phiếu"
    />
  );
}