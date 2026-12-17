'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, Eye, MoreHorizontal, Pencil, Plus, Search, Users, Zap } from 'lucide-react';
import {
  CUSTOMER_STATUS_LABELS, CUSTOMER_STATUSES, CUSTOMER_TYPE_LABELS, CUSTOMER_TYPES, CustomerPermission,
  type CustomerDto, type CustomerStatus, type CustomerType,
} from '@dt/shared';
import {
  Badge, Button, DataTable, PageHeader, ErrorState, FilterBar, Input, Menu, Select, formatMWp, formatNumber, formatVnInstant, resolvePreset, toApiRange, usePermission, useToast,
  type Column, type SortState,
} from '@/core';
import { useCustomers, useDeleteCustomer, useRestoreCustomer, useJourneySuggestions, useOrgNow } from '@/lib/api/hooks';
import { toastError } from '@/lib/api/errors';
import { CustomerDetailPanel } from '@/components/customers/CustomerDetailPanel';
import { CustomerForm } from '@/components/customers/CustomerForm';
import { NeedsUpdateBadge } from '@/components/journey/NeedsUpdateBadge';
import { KpiTile } from '@/components/customers/KpiTile';
import { CustomerIcon, StatusChip, TypeBadge, sortParam } from '@/components/customers/customerUi';
import { traceIdOf } from '@/lib/api/errors';

const PAGE_SIZES = [10, 20, 50] as const;

export default function CustomersPage() {
  const canWrite = usePermission(CustomerPermission.WRITE);
  const { toast } = useToast();
  const { now, ready, error: clockError, traceId: clockTrace, refetch: retryClock } = useOrgNow();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<CustomerStatus | ''>('');
  const [type, setType] = useState<CustomerType | ''>('');
  const [sort, setSort] = useState<SortState | null>(null);
  const [pageSize, setPageSize] = useState<number>(10);
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saved, setSaved] = useState<CustomerDto | null>(null);
  const [form, setForm] = useState<{ customer?: CustomerDto } | null>(null);
  const [showDeleted, setShowDeleted] = useState(false);
  const del = useDeleteCustomer();
  const restoreMut = useRestoreCustomer();
  const range = ready && now ? toApiRange(resolvePreset('7d', now)) : undefined;
  const { data, isLoading, error, refetch } = useCustomers({
    q, status, type, sort: sortParam(sort), deleted: showDeleted && canWrite, page, pageSize, from: range?.from, to: range?.to, enabled: ready,
  });

  useEffect(() => { // debounce search
    const t = setTimeout(() => { setQ(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const items = data?.items ?? [];
  const selected = items.find((c) => c.id === selectedId) ?? (saved && saved.id === selectedId ? saved : null) ?? items[0] ?? null;
  const total = data?.total ?? 0;
  const kpis = data?.summary.kpis;
  const deletedView = showDeleted && canWrite;
  const filtered = !!(q || status || type);

  async function remove(c: CustomerDto) {
    if (!window.confirm(`Xóa khách hàng "${c.name}"?`)) return;
    try {
      await del.mutateAsync(c.id);
      setSelectedId(null);
      toast({ title: 'Đã xóa khách hàng', tone: 'success' });
    } catch (e) {
      toastError(toast, e, 'Không xóa được khách hàng', 'Vui lòng thử lại.');
    }
  }
  async function restore(c: CustomerDto) {
    if (!window.confirm(`Khôi phục khách hàng "${c.name}"?`)) return;
    try {
      await restoreMut.mutateAsync(c.id);
      toast({ title: 'Đã khôi phục khách hàng', tone: 'success' });
    } catch (e) {
      toastError(toast, e, 'Không khôi phục được khách hàng', 'Vui lòng thử lại.');
    }
  }
  function reset() { setSearch(''); setQ(''); setStatus(''); setType(''); setPage(1); }

  const sugg = useJourneySuggestions({ limit: 100 }); // ONE org-wide call, mapped by customer
  const needsPartial = (sugg.data?.total ?? 0) > (sugg.data?.items?.length ?? 0); // capped at 100 → per-customer counts may be incomplete
  const needs = new Map<string, number>();
  for (const i of sugg.data?.items ?? []) needs.set(i.customerId, (needs.get(i.customerId) ?? 0) + 1);
  const nw = 'h-[46px] whitespace-nowrap !px-1';
  const columns: Column<CustomerDto>[] = [
    { key: 'name', header: 'Tên khách hàng', sortable: true, className: 'h-[46px] min-w-[190px]', cell: (c) => <span className="flex items-center gap-1"><CustomerIcon c={c} solid className="h-[18px] w-[18px] shrink-0 text-brand-600" /><b className="text-[13px] font-bold">{c.name}</b><NeedsUpdateBadge count={needs.get(c.id)} partial={needsPartial} /></span> },
    { key: 'type', header: 'Loại', sortable: true, className: nw, cell: (c) => <TypeBadge t={c.type} /> },
    { key: 'province', header: 'Khu vực', sortable: true, className: nw, cell: (c) => c.province ?? '—' },
    { key: 'siteCount', header: 'Số công trình', align: 'right', className: nw, cell: (c) => <span className="block pr-11">{formatNumber(c.siteCount || 0)}</span> },
    { key: 'capacity', header: 'Công suất', sortable: true, align: 'right', className: nw, cell: (c) => (c.capacityMwp === null ? '—' : formatMWp(c.capacityMwp)) },
    { key: 'status', header: 'Trạng thái', className: nw, cell: (c) => deletedView ? <Badge size="sm" dark tone="neutral">Đã xóa{c.deletedAt ? ` ${formatVnInstant(new Date(c.deletedAt))}` : ''}</Badge> : <StatusChip s={c.status} /> },
  ];

  return (
    <div className="min-[1000px]:-mr-1 space-y-4">
      <div className="pl-px"><PageHeader title="Khách hàng" /></div>
      <div className="grid grid-cols-3 gap-5">
        <KpiTile label="Tổng khách hàng" period created={data?.summary.newLast7Days.total} kpi={kpis?.total} icon={<Users />} tone="green" />
        <KpiTile label="Khách hàng doanh nghiệp" created={data?.summary.newLast7Days.enterprise} createdNoun="doanh nghiệp" kpi={kpis?.enterprise} icon={<Building2 className="stroke-sev-low-bg" />} tone="blue" />
        <KpiTile label="Đang hoạt động" created={data?.summary.newLast7Days.active} createdNoun="đang hoạt động" kpi={kpis?.active} icon={<Zap />} tone="green" />
      </div>
      <div className="!mt-[22px] [&>div]:border-0 [&>div]:p-0">
        <FilterBar onReset={filtered ? reset : undefined}>
          <div className="min-w-64 flex-1 [&_label]:sr-only">
            <Input id="cust-search" label="Tìm kiếm" leadingIcon={<Search />} placeholder="Tìm kiếm theo tên khách hàng…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select id="cust-status" label="Trạng thái" inlineLabel placeholder="Tất cả" value={status} onChange={(e) => { setStatus(e.target.value as CustomerStatus | ''); setPage(1); }}
            options={CUSTOMER_STATUSES.map((s) => ({ value: s, label: CUSTOMER_STATUS_LABELS[s] }))} />
          <Select id="cust-type" label="Loại khách hàng" inlineLabel placeholder="Tất cả" value={type} onChange={(e) => { setType(e.target.value as CustomerType | ''); setPage(1); }}
            options={CUSTOMER_TYPES.map((t) => ({ value: t, label: CUSTOMER_TYPE_LABELS[t] }))} />
          {canWrite && (
            <Select id="cust-view" label="Hiển thị" inlineLabel placeholder={false} value={showDeleted ? 'deleted' : 'active'} onChange={(e) => { setShowDeleted(e.target.value === 'deleted'); setSelectedId(null); setPage(1); }}
              options={[{ value: 'active', label: 'Đang sử dụng' }, { value: 'deleted', label: 'Đã xóa' }]} />
          )}
          {canWrite && !deletedView && <Button className="h-11 !text-base" onClick={() => setForm({})}><Plus size={22} /> Thêm khách hàng</Button>}
        </FilterBar>
      </div>
      {clockError ? <ErrorState message="Không tải được thời gian hệ thống của tổ chức." onRetry={retryClock} traceId={clockTrace} /> : (
      <div className={`!mt-[30px] -mr-3 grid ${deletedView ? 'grid-cols-[minmax(0,1fr)]' : 'grid-cols-[minmax(0,1fr)_326px]'} items-stretch gap-3`}>
        <DataTable
          caption="Khách hàng"
          columns={columns}
          rows={items}
          rowKey={(c) => c.id}
          loading={isLoading || !ready}
          error={!!error || (ready && !isLoading && !data) ? 'Không tải được danh sách khách hàng.' : false}
          errorTraceId={traceIdOf(error)}
          onRetry={() => void refetch()}
          emptyTitle={deletedView ? 'Không có khách hàng nào đã xóa.' : filtered ? 'Không có khách hàng nào khớp bộ lọc.' : 'Chưa có khách hàng nào.'}
          emptyDescription={filtered || deletedView ? undefined : canWrite ? 'Bấm “Thêm khách hàng” để bắt đầu.' : undefined}
          selectable={!deletedView}
          density="compact"
          noun="khách hàng"
          formatRange={(a, b, n) => `Hiển thị ${a}–${b} trong ${formatNumber(n)} khách hàng`}
          pageSize={pageSize}
          pageSizeOptions={PAGE_SIZES}
          onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
          total={total}
          page={page}
          onPageChange={setPage}
          sort={sort}
          onSortChange={(s) => { setSort(s); setPage(1); }}
          onRowClick={(c) => setSelectedId(c.id)}
          rowActionsHeader="Hành động"
          rowActions={(c) => deletedView ? (
            <Button size="sm" variant="secondary" aria-label={`Khôi phục ${c.name}`} loading={restoreMut.isPending && restoreMut.variables === c.id} onClick={() => void restore(c)}>Khôi phục</Button>
          ) : (
            <>
              <Link href={`/customers/${c.id}`} aria-label={`Xem ${c.name}`} className="inline-flex size-6 items-center justify-center rounded text-muted hover:bg-slate-100"><Eye size={16} /></Link>
              {canWrite && <button type="button" aria-label={`Sửa ${c.name}`} onClick={() => setForm({ customer: c })} className="inline-flex size-6 items-center justify-center rounded text-muted hover:bg-slate-100"><Pencil size={16} /></button>}
              {canWrite && <Menu label={`Thêm thao tác ${c.name}`} trigger={(p) => <button type="button" {...p} aria-label={`Thêm thao tác ${c.name}`} className="inline-flex size-6 items-center justify-center rounded text-muted hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"><MoreHorizontal size={16} aria-hidden="true" /></button>} items={[{ label: 'Xóa', danger: true, onSelect: () => void remove(c) }]} />}
            </>
          )}
        />
        {selected && !deletedView && <CustomerDetailPanel customer={selected} canWrite={canWrite} onEdit={() => setForm({ customer: selected })} onDelete={() => void remove(selected)} />}
      </div>
      )}
      {form && <CustomerForm customer={form.customer} onClose={() => setForm(null)} onSaved={(c) => { setSaved(c); setSelectedId(c.id); setForm(null); }} />}
    </div>
  );
}
