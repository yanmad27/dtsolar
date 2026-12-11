'use client';
import { Suspense, use, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Card, EmptyState, ErrorState, LinkButton, LoadingSkeleton, PageHeader, Timeline, formatVnInstant } from '@/core';
import { useSiteEvents } from '@/lib/api/hooks';
import { eventItems } from '@/components/monitoring/DayView';
import { errorStateProps } from '@/lib/api/errors';

const PAGE_SIZE = 20;

function Events({ siteId }: { siteId: string }) {
  const date = useSearchParams().get('date') ?? '';
  const [page, setPage] = useState(1);
  const q = useSiteEvents(siteId, /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '', page, PAGE_SIZE);
  if (q.isPending) return <LoadingSkeleton lines={6} />;
  if (q.error || !q.data) return <ErrorState message="Không tải được danh sách sự kiện." {...errorStateProps(q.error)} onRetry={() => void q.refetch()} />;
  const pages = Math.max(1, Math.ceil(q.data.total / PAGE_SIZE));
  return (
    <Card title={`Sự kiện${q.data.summary ? ` ngày ${formatVnInstant(new Date(q.data.summary.from))}` : ''}`}>
      {q.data.items.length === 0 ? <EmptyState title="Chưa có sự kiện" /> : <Timeline items={eventItems(q.data.items)} />}
      {pages > 1 && (
        <div className="mt-2 flex items-center justify-end gap-2 text-sm">
          <button type="button" className="rounded border border-line px-3 py-1 disabled:opacity-40" disabled={page <= 1} onClick={() => setPage(page - 1)}>Trước</button>
          <span>Trang {page}/{pages}</span>
          <button type="button" className="rounded border border-line px-3 py-1 disabled:opacity-40" disabled={page >= pages} onClick={() => setPage(page + 1)}>Sau</button>
        </div>
      )}
    </Card>
  );
}

export default function SiteEventsPage({ params }: { params: Promise<{ siteId: string }> }) {
  const { siteId } = use(params);
  return (
    <div className="space-y-4">
      <PageHeader title="Sự kiện công trình" actions={<LinkButton href={`/sites/${siteId}/monitoring`} variant="secondary"><ArrowLeft size={16} /> Về giám sát</LinkButton>} />
      <Suspense fallback={<LoadingSkeleton lines={6} />}><Events siteId={siteId} /></Suspense>
    </div>
  );
}
