'use client';
import { useState } from 'react';
import { CONNECTOR_VENDOR_LABELS, type SiteDto } from '@dt/shared';
import { Badge, DataTable, EmptyState, LinkButton, PageHeader, StatusBadge, formatMWp, formatNumber, type Column } from '@/core';
import { useSites } from '@/lib/api/hooks';

const PAGE_SIZE = 10;
const formatCapacity = (kwp: number) => (kwp >= 1000 ? formatMWp(kwp / 1000) : `${formatNumber(kwp, 2)} kWp`);

const columns: Column<SiteDto>[] = [
  { key: 'name', header: 'Công trình', sortable: true, cell: (s) => <LinkButton href={`/sites/${s.id}/monitoring`} variant="ghost" size="sm">{s.name}</LinkButton> },
  { key: 'vendor', header: 'Hãng inverter', cell: (s) => (s.connectorVendor ? <Badge tone="info">{CONNECTOR_VENDOR_LABELS[s.connectorVendor]}</Badge> : '—') },
  { key: 'capacityKwp', header: 'Công suất', align: 'right', cell: (s) => formatCapacity(s.capacityKwp) },
  { key: 'status', header: 'Trạng thái', cell: (s) => <StatusBadge kind="site" value={s.status} /> },
];

export default function MonitoringPage() {
  const [page, setPage] = useState(1);
  const { data, isLoading, error, refetch } = useSites({ page, pageSize: PAGE_SIZE });
  const empty = !isLoading && !error && data?.total === 0;
  return (
    <div className="space-y-4">
      <PageHeader title="Giám sát" description="Chọn công trình để xem dữ liệu vận hành." />
      {empty ? (
        <EmptyState title="Chưa có công trình" description="Thêm công trình để bắt đầu giám sát." action={<LinkButton href="/projects/add">Thêm công trình</LinkButton>} />
      ) : (
        <DataTable caption="Công trình" columns={columns} rows={data?.items ?? []} rowKey={(s) => s.id} loading={isLoading} pageSize={PAGE_SIZE} total={data?.total ?? 0} page={page} onPageChange={setPage}
          error={error ? 'Không tải được danh sách công trình.' : undefined} onRetry={() => void refetch()} />
      )}
    </div>
  );
}
