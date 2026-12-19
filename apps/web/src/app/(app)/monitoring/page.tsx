'use client';
import { useEffect, useState } from 'react';
import { CONNECTOR_VENDORS, CONNECTOR_VENDOR_LABELS, SITE_STATUSES, SITE_STATUS_LABELS, type ConnectorVendor, type SiteDto, type SiteStatus } from '@dt/shared';
import { Badge, DataTable, EmptyState, FilterBar, Input, LinkButton, PageHeader, Select, StatusBadge, formatMWp, formatNumber, type Column } from '@/core';
import { useSites } from '@/lib/api/hooks';
import { VendorBadges } from '@/components/monitoring/VendorBadges';
import { traceIdOf } from '@/lib/api/errors';
import { SiteNameLink, siteMonitoringHref } from '@/components/siteLinks';

const PAGE_SIZE = 10;
const formatCapacity = (kwp: number) => (kwp >= 1000 ? formatMWp(kwp / 1000) : `${formatNumber(kwp, 2)} kWp`);

const columns: Column<SiteDto>[] = [
  { key: 'name', header: 'Công trình', cell: (s) => <SiteNameLink siteId={s.id} name={s.name} /> },
  { key: 'customer', header: 'Khách hàng', cell: (s) => s.customerName ?? '—' },
  { key: 'province', header: 'Khu vực', cell: (s) => s.province ?? '—' },
  { key: 'vendor', header: 'Hãng inverter', cell: (s) => (<span className="inline-flex flex-wrap items-center gap-1"><VendorBadges vendors={s.vendors} />{s.telemetrySource === 'simulated' && <Badge tone="warning">mô phỏng</Badge>}</span>) },
  { key: 'capacityKwp', header: 'Công suất', align: 'right', cell: (s) => formatCapacity(s.capacityKwp) },
  { key: 'status', header: 'Trạng thái', cell: (s) => <StatusBadge kind="site" value={s.status} /> },
  { key: 'actions', header: 'Thao tác', cell: (s) => <LinkButton href={siteMonitoringHref(s.id)} variant="secondary" size="sm" aria-label={`Giám sát ${s.name}`}>Giám sát</LinkButton> },
];

export default function MonitoringPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [vendor, setVendor] = useState<ConnectorVendor | ''>('');
  const [status, setStatus] = useState<SiteStatus | ''>('');
  const { data, isLoading, error, refetch } = useSites({ q, page, pageSize: PAGE_SIZE, connectorVendor: vendor, status });
  useEffect(() => {
    const t = setTimeout(() => { setQ(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);
  const filtered = !!q || !!vendor || !!status;
  const empty = !isLoading && !error && data?.total === 0 && !filtered;
  const reset = () => { setSearch(''); setQ(''); setVendor(''); setStatus(''); setPage(1); };
  const filters = (
    <FilterBar onReset={filtered ? reset : undefined}>
      <Input id="mon-search" label="Tìm công trình" placeholder="Tìm theo tên công trình..." value={search} onChange={(e) => setSearch(e.target.value)} />
      <Select id="mon-vendor" label="Hãng inverter" placeholder="Tất cả" value={vendor} onChange={(e) => { setVendor(e.target.value as ConnectorVendor | ''); setPage(1); }}
        options={CONNECTOR_VENDORS.map((v) => ({ value: v, label: CONNECTOR_VENDOR_LABELS[v] }))} />
      <Select id="mon-status" label="Trạng thái" placeholder="Tất cả" value={status} onChange={(e) => { setStatus(e.target.value as SiteStatus | ''); setPage(1); }}
        options={SITE_STATUSES.map((s) => ({ value: s, label: SITE_STATUS_LABELS[s] }))} />
    </FilterBar>
  );
  return (
    <div className="space-y-4">
      <PageHeader title="Giám sát" description="Chọn công trình để xem dữ liệu vận hành." />
      {empty ? (
        <EmptyState title="Chưa có công trình" description="Thêm công trình để bắt đầu giám sát." action={<LinkButton href="/projects/add">Thêm công trình</LinkButton>} />
      ) : (
        <DataTable caption="Công trình" filters={filters} columns={columns} rows={data?.items ?? []} rowKey={(s) => s.id} loading={isLoading} pageSize={PAGE_SIZE} total={data?.total ?? 0} page={page} onPageChange={setPage} noun="công trình"
          emptyTitle="Không có công trình phù hợp" error={error ? 'Không tải được danh sách công trình.' : undefined} errorTraceId={traceIdOf(error)} onRetry={() => void refetch()} />
      )}
    </div>
  );
}
