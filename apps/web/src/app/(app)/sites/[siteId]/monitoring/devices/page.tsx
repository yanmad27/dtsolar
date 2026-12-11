'use client';
import { use, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { DataTable, LinkButton, PageHeader } from '@/core';
import { useSiteDevices } from '@/lib/api/hooks';
import { deviceColumnsFor } from '@/components/monitoring/DayView';
import { traceIdOf } from '@/lib/api/errors';

const PAGE_SIZE = 10;

export default function SiteDevicesPage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = use(params);
  const [page, setPage] = useState(1);
  const q = useSiteDevices(siteId, page, PAGE_SIZE);
  return (
    <div className="space-y-4">
      <PageHeader title="Danh sách inverter" actions={<LinkButton href={`/sites/${siteId}/monitoring`} variant="secondary"><ArrowLeft size={16} /> Về giám sát</LinkButton>} />
      <DataTable caption="Inverter của công trình" columns={deviceColumnsFor(q.data?.items ?? [])} rows={q.data?.items ?? []} rowKey={(i) => i.id} loading={q.isPending} pageSize={PAGE_SIZE} total={q.data?.total ?? 0} page={page} onPageChange={setPage} noun="inverter"
        error={q.error ? 'Không tải được danh sách inverter.' : undefined} errorTraceId={traceIdOf(q.error)} onRetry={() => void q.refetch()} emptyTitle="Chưa có inverter." />
    </div>
  );
}
