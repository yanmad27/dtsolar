'use client';
import { useEffect, useState } from 'react';
import { Building2, Eye, Pencil, Plus, Trash2, Users, Zap } from 'lucide-react';
import {
  CUSTOMER_STATUS_LABELS, CUSTOMER_STATUSES, CUSTOMER_TYPE_LABELS, CUSTOMER_TYPES, CustomerPermission,
  type CustomerDto, type CustomerStatus, type CustomerType,
} from '@dt/shared';
import {
  Badge, Button, DataTable, DetailRow, FilterBar, Input, PageHeader, Select, SidePanel, StatCard, formatMWp, formatNumber, useToast,
  type Column,
} from '@/core';
import { useAuth } from '@/lib/api/auth';
import { useCustomers, useDeleteCustomer } from '@/lib/api/hooks';
import { CustomerForm } from './CustomerForm';

const PAGE_SIZE = 10;

function StatusChip({ s }: { s: CustomerStatus }) {
  return <Badge tone={s === 'active' ? 'success' : 'warning'}>{s === 'active' ? '●' : '○'} {CUSTOMER_STATUS_LABELS[s]}</Badge>;
}

const delta = (n: number) => <Badge tone={n > 0 ? 'success' : 'neutral'}>{n > 0 ? `▲ +${formatNumber(n)}` : '—'} trong 7 ngày qua</Badge>;

export default function CustomersPage() {
  const { user } = useAuth();
  // core's Can/usePermission only accept the base PermissionCode enum; feature permission strings need a core fix (proposed issue).
  const canWrite = !!user?.permissions.includes(CustomerPermission.WRITE);
  const { toast } = useToast();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<CustomerStatus | ''>('');
  const [type, setType] = useState<CustomerType | ''>('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saved, setSaved] = useState<CustomerDto | null>(null);
  const [form, setForm] = useState<{ customer?: CustomerDto } | null>(null);
  const del = useDeleteCustomer();
  const { data, isLoading, error, refetch } = useCustomers({ q, status, type, page, pageSize: PAGE_SIZE });

  useEffect(() => { // debounce search
    const t = setTimeout(() => { setQ(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const items = data?.items ?? [];
  const selected = items.find((c) => c.id === selectedId) ?? (saved && saved.id === selectedId ? saved : null) ?? items[0] ?? null;
  const total = data?.total ?? 0;
  const sum = data?.summary;
  const filtered = !!(q || status || type);

  async function remove(c: CustomerDto) {
    if (!window.confirm(`Xóa khách hàng "${c.name}"?`)) return;
    await del.mutateAsync(c.id);
    setSelectedId(null);
    toast({ title: 'Đã xóa khách hàng', tone: 'success' });
  }

  const columns: Column<CustomerDto>[] = [
    { key: 'name', header: 'Tên khách hàng', cell: (c) => <><b>{c.name}</b><span className="block text-xs text-muted">{c.code}</span></> },
    { key: 'type', header: 'Loại', cell: (c) => <Badge tone={c.type === 'doanh_nghiep' ? 'info' : 'success'}>{CUSTOMER_TYPE_LABELS[c.type]}</Badge> },
    { key: 'province', header: 'Khu vực', cell: (c) => c.province ?? '—' },
    { key: 'siteCount', header: 'Số công trình', cell: (c) => formatNumber(c.siteCount || 0) },
    { key: 'capacityMwp', header: 'Công suất', cell: (c) => (c.capacityMwp === null ? '—' : formatMWp(c.capacityMwp)) },
    { key: 'status', header: 'Trạng thái', cell: (c) => <StatusChip s={c.status} /> },
  ];

  const filters = (
    <FilterBar>
      <Input id="cust-search" label="Tìm kiếm" placeholder="Tìm theo tên, mã hoặc số điện thoại..." value={search} onChange={(e) => setSearch(e.target.value)} />
      <Select id="cust-status" label="Trạng thái" placeholder="Tất cả" value={status} onChange={(e) => { setStatus(e.target.value as CustomerStatus | ''); setPage(1); }}
        options={CUSTOMER_STATUSES.map((s) => ({ value: s, label: CUSTOMER_STATUS_LABELS[s] }))} />
      <Select id="cust-type" label="Loại khách hàng" placeholder="Tất cả" value={type} onChange={(e) => { setType(e.target.value as CustomerType | ''); setPage(1); }}
        options={CUSTOMER_TYPES.map((t) => ({ value: t, label: CUSTOMER_TYPE_LABELS[t] }))} />
    </FilterBar>
  );

  return (
    <div className="space-y-4">
      <PageHeader title="Khách hàng" actions={canWrite ? <Button onClick={() => setForm({})}><Plus size={16} /> Thêm khách hàng</Button> : undefined} />
      {sum && (
        <div className="grid grid-cols-3 gap-4">
          <StatCard label="Tổng khách hàng" value={<>{formatNumber(sum.total)} {delta(sum.newLast7Days.total)}</>} icon={<Users size={20} />} />
          <StatCard label="Khách hàng doanh nghiệp" value={<>{formatNumber(sum.enterprise)} {delta(sum.newLast7Days.enterprise)}</>} icon={<Building2 size={20} />} />
          <StatCard label="Đang hoạt động" value={<>{formatNumber(sum.active)} {delta(sum.newLast7Days.active)}</>} icon={<Zap size={20} />} />
        </div>
      )}
      <div className="grid grid-cols-[1fr_320px] items-start gap-4">
        <DataTable
          caption="Khách hàng"
          columns={columns}
          rows={items}
          rowKey={(c) => c.id}
          loading={isLoading}
          error={!!error || (!isLoading && !data) ? 'Không tải được danh sách khách hàng.' : false}
          onRetry={() => void refetch()}
          emptyTitle={filtered ? 'Không có khách hàng nào khớp bộ lọc.' : 'Chưa có khách hàng nào.'}
          emptyDescription={filtered ? undefined : canWrite ? 'Bấm “Thêm khách hàng” để bắt đầu.' : undefined}
          filters={filters}
          pageSize={PAGE_SIZE}
          total={total}
          page={page}
          onPageChange={setPage}
          onRowClick={(c) => setSelectedId(c.id)}
          rowActions={(c) => (
            <>
              <Button size="sm" variant="ghost" aria-label="Xem" onClick={() => setSelectedId(c.id)}><Eye size={16} /></Button>
              {canWrite && <>
                <Button size="sm" variant="ghost" aria-label="Sửa" onClick={() => setForm({ customer: c })}><Pencil size={16} /></Button>
                <Button size="sm" variant="ghost" aria-label="Xóa" onClick={() => void remove(c)}><Trash2 size={16} /></Button>
              </>}
            </>
          )}
        />
        {selected && (
          <SidePanel title={selected.name} subtitle={<StatusChip s={selected.status} />}>
            <dl>
              <DetailRow label="Người liên hệ">{selected.contactName ? <>{selected.contactName}{selected.contactTitle && <span className="block text-xs text-muted">{selected.contactTitle}</span>}</> : '—'}</DetailRow>
              <DetailRow label="Điện thoại">{selected.phone ?? '—'}</DetailRow>
              <DetailRow label="Email">{selected.email ?? '—'}</DetailRow>
              <DetailRow label="Khu vực">{selected.province ?? '—'}</DetailRow>
              <DetailRow label="Tổng số công trình">{formatNumber(selected.siteCount)}</DetailRow>
              <DetailRow label="Tổng công suất">{selected.capacityMwp === null ? '—' : formatMWp(selected.capacityMwp)}</DetailRow>
            </dl>
            {canWrite && <Button variant="secondary" className="mt-4 w-full" onClick={() => setForm({ customer: selected })}>Xem chi tiết khách hàng →</Button>}
          </SidePanel>
        )}
      </div>
      {form && <CustomerForm customer={form.customer} onClose={() => setForm(null)} onSaved={(c) => { setSaved(c); setSelectedId(c.id); setForm(null); }} />}
    </div>
  );
}
