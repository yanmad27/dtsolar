'use client';
import Link from 'next/link';
import { CONNECTOR_VENDOR_LABELS, type SiteDto } from '@dt/shared';
import { Badge, DataTable, EmptyState, LinkButton, PageHeader, StatusBadge, formatMWp, formatNumber, type Column } from '@/core';
import { useSites } from '@/lib/api/hooks';

const formatCapacity = (kwp: number) => (kwp >= 1000 ? formatMWp(kwp / 1000) : `${formatNumber(kwp, 2)} kWp`);

const columns: Column<SiteDto>[] = [
  { key: 'name', header: 'Công trình', sortable: true, cell: (s) => <Link className="font-semibold text-brand-700 hover:underline" href={`/sites/${s.id}/monitoring`}>{s.name}</Link> },
  { key: 'vendor', header: 'Hãng inverter', cell: (s) => (s.connectorVendor ? <Badge tone="info">{CONNECTOR_VENDOR_LABELS[s.connectorVendor]}</Badge> : '—') },
  { key: 'capacityKwp', header: 'Công suất', align: 'right', cell: (s) => formatCapacity(s.capacityKwp) },
  { key: 'status', header: 'Trạng thái', cell: (s) => <StatusBadge kind="site" value={s.status} /> },
];

export default function MonitoringPage() {
  const { data, isLoading, error, refetch } = useSites({ page: 1, pageSize: 100 });
  const empty = !isLoading && !error && data?.items.length === 0;
  return (
    <div className="space-y-4">
      <PageHeader title="Giám sát" description="Chọn công trình để xem dữ liệu vận hành." />
      {empty ? (
        <EmptyState title="Chưa có công trình" description="Thêm công trình để bắt đầu giám sát." action={<LinkButton href="/projects/add">Thêm công trình</LinkButton>} />
      ) : (
        <DataTable caption="Công trình" columns={columns} rows={data?.items ?? []} rowKey={(s) => s.id} loading={isLoading}
          error={error ? 'Không tải được danh sách công trình.' : undefined} onRetry={() => void refetch()} />
      )}
    </div>
  );
}
