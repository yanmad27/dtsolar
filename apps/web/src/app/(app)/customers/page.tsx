'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, Eye, Pencil, Plus, Search, Users, Zap } from 'lucide-react';
import {
  CUSTOMER_STATUS_LABELS, CUSTOMER_STATUSES, CUSTOMER_TYPE_LABELS, CUSTOMER_TYPES, CustomerPermission,
  type CustomerDto, type CustomerKpi, type CustomerStatus, type CustomerType,
} from '@dt/shared';
import {
  Button, DataTable, FilterBar, Input, Menu, PageHeader, Select, StatCard, formatMWp, formatNumber, resolvePreset, toApiRange, usePermission, useToast,
  type Column, type SortState,
} from '@/core';
import { useCustomers, useDeleteCustomer, useOrgNow } from '@/lib/api/hooks';
import { CustomerDetailPanel } from '@/components/customers/CustomerDetailPanel';
import { CustomerForm } from '@/components/customers/CustomerForm';
import { CustomerIcon, StatusChip, TypeBadge, sortParam } from '@/components/customers/customerUi';

const PAGE_SIZES = [10, 20, 50] as const;

function Kpi({ label, kpi, icon, tone }: { label: string; kpi?: CustomerKpi; icon: React.ReactNode; tone?: 'blue' | 'green' }) {
  return (
    <StatCard label={label} value={kpi ? formatNumber(kpi.current) : '—'} icon={icon} tone={tone} loading={!kpi}
      deltaAbs={kpi?.delta} delta={kpi?.deltaPct ?? undefined} deltaLabel="so với 7 ngày trước" />
  );
}

export default function CustomersPage() {
  const canWrite = usePermission(CustomerPermission.WRITE);
  const { toast } = useToast();
  const { now, ready } = useOrgNow();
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
  const del = useDeleteCustomer();
  const range = ready && now ? toApiRange(resolvePreset('7d', now)) : undefined;
  const { data, isLoading, error, refetch } = useCustomers({
    q, status, type, sort: sortParam(sort), page, pageSize, from: range?.from, to: range?.to, enabled: ready,
  });

  useEffect(() => { // debounce search
    const t = setTimeout(() => { setQ(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const items = data?.items ?? [];
  const selected = items.find((c) => c.id === selectedId) ?? (saved && saved.id === selectedId ? saved : null) ?? items[0] ?? null;
  const total = data?.total ?? 0;
  const kpis = data?.summary.kpis;
  const filtered = !!(q || status || type);

  async function remove(c: CustomerDto) {
    if (!window.confirm(`Xóa khách hàng "${c.name}"?`)) return;
    await del.mutateAsync(c.id);
    setSelectedId(null);
    toast({ title: 'Đã xóa khách hàng', tone: 'success' });
  }
  function reset() { setSearch(''); setQ(''); setStatus(''); setType(''); setPage(1); }

  const columns: Column<CustomerDto>[] = [
    { key: 'name', header: 'Tên khách hàng', sortable: true, className: 'min-w-36', cell: (c) => <span className="flex items-center gap-2"><CustomerIcon c={c} /><b title={c.code}>{c.name}</b></span> },
    { key: 'type', header: 'Loại', className: 'whitespace-nowrap', cell: (c) => <TypeBadge t={c.type} /> },
    { key: 'province', header: 'Khu vực', className: 'min-w-20', cell: (c) => c.province ?? '—' },
    { key: 'siteCount', header: 'Số công trình', sortable: true, align: 'right', className: 'w-20', cell: (c) => formatNumber(c.siteCount || 0) },
    { key: 'capacity', header: 'Công suất', sortable: true, align: 'right', className: 'whitespace-nowrap', cell: (c) => (c.capacityMwp === null ? '—' : formatMWp(c.capacityMwp)) },
    { key: 'status', header: 'Trạng thái', className: 'whitespace-nowrap', cell: (c) => <StatusChip s={c.status} /> },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Khách hàng" />
      <div className="grid grid-cols-3 gap-4">
        <Kpi label="Tổng khách hàng" kpi={kpis?.total} icon={<Users size={20} />} />
        <Kpi label="Khách hàng doanh nghiệp" kpi={kpis?.enterprise} icon={<Building2 size={20} />} tone="blue" />
        <Kpi label="Đang hoạt động" kpi={kpis?.active} icon={<Zap size={20} />} />
      </div>
      <div className="[&>div]:border-0 [&>div]:p-0">
        <FilterBar onReset={filtered ? reset : undefined}>
          <div className="min-w-64 flex-1 [&_label]:sr-only">
            <Input id="cust-search" label="Tìm kiếm" leadingIcon={<Search />} placeholder="Tìm theo tên khách hàng..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select id="cust-status" label="Trạng thái" inlineLabel placeholder="Tất cả" value={status} onChange={(e) => { setStatus(e.target.value as CustomerStatus | ''); setPage(1); }}
            options={CUSTOMER_STATUSES.map((s) => ({ value: s, label: CUSTOMER_STATUS_LABELS[s] }))} />
          <Select id="cust-type" label="Loại khách hàng" inlineLabel placeholder="Tất cả" value={type} onChange={(e) => { setType(e.target.value as CustomerType | ''); setPage(1); }}
            options={CUSTOMER_TYPES.map((t) => ({ value: t, label: CUSTOMER_TYPE_LABELS[t] }))} />
          {canWrite && <Button onClick={() => setForm({})}><Plus size={16} /> Thêm khách hàng</Button>}
        </FilterBar>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_304px] items-start gap-4">
        <DataTable
          caption="Khách hàng"
          columns={columns}
          rows={items}
          rowKey={(c) => c.id}
          loading={isLoading || !ready}
          error={!!error || (ready && !isLoading && !data) ? 'Không tải được danh sách khách hàng.' : false}
          onRetry={() => void refetch()}
          emptyTitle={filtered ? 'Không có khách hàng nào khớp bộ lọc.' : 'Chưa có khách hàng nào.'}
          emptyDescription={filtered ? undefined : canWrite ? 'Bấm “Thêm khách hàng” để bắt đầu.' : undefined}
          selectable
          noun="khách hàng"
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
          rowActions={(c) => (
            <>
              <Link href={`/customers/${c.id}`} aria-label={`Xem ${c.name}`} className="rounded p-1 text-muted hover:bg-slate-100"><Eye size={16} /></Link>
              {canWrite && <Button size="sm" variant="ghost" aria-label={`Sửa ${c.name}`} onClick={() => setForm({ customer: c })}><Pencil size={16} /></Button>}
              {canWrite && <Menu label={`Thêm thao tác ${c.name}`} items={[{ label: 'Xóa', danger: true, onSelect: () => void remove(c) }]} />}
            </>
          )}
        />
        {selected && <CustomerDetailPanel customer={selected} canWrite={canWrite} onEdit={() => setForm({ customer: selected })} onDelete={() => void remove(selected)} />}
      </div>
      {form && <CustomerForm customer={form.customer} onClose={() => setForm(null)} onSaved={(c) => { setSaved(c); setSelectedId(c.id); setForm(null); }} />}
    </div>
  );
}
