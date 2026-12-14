'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import {
  CONNECTOR_VENDOR_LABELS, CONNECTOR_VENDORS, SITE_LIFECYCLE_LABELS, SITE_LIFECYCLE_STAGES, SITE_STATUS_LABELS, SITE_STATUSES, SitePermission,
  type ConnectorVendor, type SiteDto, type SiteLifecycleStage, type SiteStatus,
} from '@dt/shared';
import { Badge, Can, DataTable, FilterBar, Input, LinkButton, PageHeader, Select, StatCard, StatusBadge, formatDate, formatMWp, formatNumber, type Column } from '@/core';
import { useSites } from '@/lib/api/hooks';
import { VendorBadges } from '@/components/monitoring/VendorBadges';
import { traceIdOf } from '@/lib/api/errors';

const PAGE_SIZE = 10;
const formatCapacity = (kwp: number) => (kwp >= 1000 ? formatMWp(kwp / 1000) : `${formatNumber(kwp, 2)} kWp`);

export default function ProjectsPage() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<SiteStatus | ''>('');
  const [stage, setStage] = useState<SiteLifecycleStage | ''>('');
  const [vendor, setVendor] = useState<ConnectorVendor | ''>('');
  const [page, setPage] = useState(1);
  const { data, isLoading, error, refetch } = useSites({ q, status, lifecycleStage: stage, connectorVendor: vendor, page, pageSize: PAGE_SIZE });

  useEffect(() => {
    const t = setTimeout(() => { setQ(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const filtered = !!(q || status || stage || vendor);
  const sum = data?.summary;
  const reset = () => { setSearch(''); setQ(''); setStatus(''); setStage(''); setVendor(''); setPage(1); };

  const columns: Column<SiteDto>[] = [
    { key: 'name', header: 'Công trình', cell: (s) => <><Link href={`/projects/${s.id}`} onClick={(e) => e.stopPropagation()} className="font-bold text-brand-700 hover:underline">{s.name}</Link><br /><small>{s.code ?? s.slug}</small></> },
    { key: 'customerName', header: 'Khách hàng', cell: (s) => s.customerName ?? '—' },
    { key: 'capacityKwp', header: 'Công suất', align: 'right', cell: (s) => formatCapacity(s.capacityKwp) },
    { key: 'vendor', header: 'Hãng / kết nối', cell: (s) => <VendorBadges vendors={s.vendors} /> },
    { key: 'deviceCount', header: 'Thiết bị', align: 'right', cell: (s) => formatNumber(s.deviceCount) },
    { key: 'lifecycleStage', header: 'Giai đoạn', cell: (s) => <Badge tone="neutral">{SITE_LIFECYCLE_LABELS[s.lifecycleStage]}</Badge> },
    { key: 'status', header: 'Trạng thái', cell: (s) => <StatusBadge kind="site" value={s.status} /> },
    { key: 'commissioningDate', header: 'Ngày vận hành', cell: (s) => formatDate(s.commissioningDate) },
  ];

  const filters = (
    <FilterBar onReset={filtered ? reset : undefined}>
      <Input id="site-search" label="Tìm kiếm" placeholder="Tìm theo tên, mã hoặc địa chỉ..." value={search} onChange={(e) => setSearch(e.target.value)} />
      <Select id="site-status" label="Trạng thái" placeholder="Tất cả" value={status} onChange={(e) => { setStatus(e.target.value as SiteStatus | ''); setPage(1); }}
        options={SITE_STATUSES.map((s) => ({ value: s, label: SITE_STATUS_LABELS[s] }))} />
      <Select id="site-stage" label="Giai đoạn" placeholder="Tất cả" value={stage} onChange={(e) => { setStage(e.target.value as SiteLifecycleStage | ''); setPage(1); }}
        options={SITE_LIFECYCLE_STAGES.map((s) => ({ value: s, label: SITE_LIFECYCLE_LABELS[s] }))} />
      <Select id="site-vendor" label="Hãng inverter" placeholder="Tất cả" value={vendor} onChange={(e) => { setVendor(e.target.value as ConnectorVendor | ''); setPage(1); }}
        options={CONNECTOR_VENDORS.map((v) => ({ value: v, label: CONNECTOR_VENDOR_LABELS[v] }))} />
    </FilterBar>
  );

  return (
    <div className="space-y-4">
      <PageHeader title="Công trình" actions={<Can permission={SitePermission.WRITE}><LinkButton href="/projects/add"><Plus size={16} /> Thêm công trình</LinkButton></Can>} />
      {sum && (
        <div className="grid grid-cols-3 gap-4">
          <StatCard label="Tổng công trình" value={formatNumber(sum.total)} />
          <StatCard label="Tổng công suất" value={formatMWp(sum.capacityMwp)} />
          <StatCard label="Tổng thiết bị" value={formatNumber(sum.deviceCount)} />
        </div>
      )}
      <DataTable
        caption="Công trình"
        columns={columns}
        rows={data?.items ?? []}
        rowKey={(s) => s.id}
        onRowClick={(s) => router.push(`/projects/${s.id}`)}
        loading={isLoading}
        error={!!error || (!isLoading && !data) ? 'Không tải được danh sách công trình.' : false}
        errorTraceId={traceIdOf(error)}
        onRetry={() => void refetch()}
        emptyTitle={filtered ? 'Không có công trình nào khớp bộ lọc.' : 'Chưa có công trình nào.'}
        emptyDescription={filtered ? undefined : 'Bấm “Thêm công trình” để bắt đầu.'}
        filters={filters}
        pageSize={PAGE_SIZE}
        total={data?.total ?? 0}
        page={page}
        onPageChange={setPage}
      />
    </div>
  );
}
