'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Pencil } from 'lucide-react';
import { BULK_STAGE_MAX_SITES, CONNECTOR_VENDOR_LABELS, CustomerPermission, SiteStagePermission, SITE_LIFECYCLE_LABELS, SITE_STATUS_LABELS, type ConnectorVendor, type SiteLifecycleStage, type SiteStatus } from '@dt/shared';
import { Badge, Button, Card, DataTable, EmptyState, ErrorState, LoadingSkeleton, PageHeader, formatMWp, formatNumber, usePermission, type Column } from '@/core';
import { HttpError } from '@/lib/api/client';
import { useCustomer } from '@/lib/api/hooks';
import { BulkStageBar } from '@/components/journey/BulkStageBar';
import { SuggestionsList } from '@/components/journey/SuggestionsList';
import { JourneySection } from '@/components/journey/JourneySection';
import { CustomerForm } from '@/components/customers/CustomerForm';
import { StatusChip, TypeBadge, contactDisplay } from '@/components/customers/customerUi';
import { errorStateProps, traceIdOf } from '@/lib/api/errors';
import { TraceIdLine } from '@/core/feedback/TraceId';

type SiteRow = { id: string; name: string; capacityKwp: number; connectorVendor: string | null; status: string; lifecycleStage?: SiteLifecycleStage | null };

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt className="text-xs text-muted">{label}</dt><dd className="mt-0.5 text-sm font-medium text-ink">{children}</dd></div>;
}

export default function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const canWrite = usePermission(CustomerPermission.WRITE);
  const { data: c, isPending, error, refetch } = useCustomer(id ?? null);
  const [editing, setEditing] = useState(false);
  const canBulk = usePermission(SiteStagePermission.WRITE);
  const [sel, setSel] = useState<string[]>([]);
  const back = <Link href="/customers" className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline"><ArrowLeft size={16} /> Danh sách khách hàng</Link>;

  if (isPending) return <div className="space-y-4">{back}<LoadingSkeleton lines={6} /></div>;
  if (error instanceof HttpError && error.status === 404) return <div className="space-y-4">{back}<EmptyState title="Không tìm thấy khách hàng" description="Khách hàng không tồn tại hoặc đã bị xóa." />{traceIdOf(error) && <TraceIdLine traceId={traceIdOf(error)!} />}</div>;
  if (error || !c) return <div className="space-y-4">{back}<ErrorState message="Không tải được thông tin khách hàng." {...errorStateProps(error)} onRetry={() => void refetch()} /></div>;

  const contact = contactDisplay(c);
  const bulk = canBulk && c.sites.items.length >= 2;
  const allIds = c.sites.items.slice(0, BULK_STAGE_MAX_SITES).map((s) => s.id);
  const toggle = (sid: string) => setSel((cur) => (cur.includes(sid) ? cur.filter((x) => x !== sid) : cur.length >= BULK_STAGE_MAX_SITES ? cur : [...cur, sid]));
  const columns: Column<SiteRow>[] = [
    ...(bulk ? [{ key: 'select', header: 'Chọn', className: 'w-10', cell: (s: SiteRow) => <input type="checkbox" aria-label={`Chọn ${s.name}`} className="size-4 accent-brand-600" checked={sel.includes(s.id)} onChange={() => toggle(s.id)} /> }] : []),
    { key: 'name', header: 'Tên công trình', cell: (s) => <Link href={`/projects/${s.id}`} className="font-medium text-brand-700 hover:underline">{s.name}</Link> },
    { key: 'capacityKwp', header: 'Công suất', align: 'right', cell: (s) => formatMWp(s.capacityKwp / 1000) },
    { key: 'connectorVendor', header: 'Nhà cung cấp', cell: (s) => (s.connectorVendor ? CONNECTOR_VENDOR_LABELS[s.connectorVendor as ConnectorVendor] ?? s.connectorVendor : '—') },
    { key: 'lifecycleStage', header: 'Giai đoạn', cell: (s) => (s.lifecycleStage ? <Badge>{SITE_LIFECYCLE_LABELS[s.lifecycleStage]}</Badge> : 'chưa có dữ liệu') },
    { key: 'status', header: 'Trạng thái', cell: (s) => <Badge>{SITE_STATUS_LABELS[s.status as SiteStatus] ?? s.status}</Badge> },
  ];

  return (
    <div className="space-y-4">
      {back}
      <PageHeader title={c.name} description={c.code} actions={canWrite ? <Button variant="secondary" onClick={() => setEditing(true)}><Pencil size={16} /> Sửa</Button> : undefined} />
      <div className="flex gap-2"><StatusChip s={c.status} /><TypeBadge t={c.type} /></div>
      <Card title="Thông tin liên hệ">
        <dl className="grid grid-cols-3 gap-4">
          <Info label="Người liên hệ">{contact ?? '—'}{c.contactTitle && <><br /><small className="font-normal text-muted">{c.contactTitle}</small></>}</Info>
          <Info label="Điện thoại">{c.phone ?? '—'}</Info>
          <Info label="Email">{c.email ?? '—'}</Info>
          <Info label="Khu vực">{c.province ?? '—'}</Info>
          <Info label="Địa chỉ">{c.address ?? '—'}</Info>
          <Info label="Mã số thuế">{c.taxCode ?? '—'}</Info>
        </dl>
      </Card>
      <Card title={`Công trình (${formatNumber(c.sites.total)} · ${formatMWp(c.sites.capacityMwp)})`}>
        {bulk && (
          <div className="mb-3 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" className="size-4 accent-brand-600" checked={sel.length > 0 && sel.length === allIds.length} ref={(el) => { if (el) el.indeterminate = sel.length > 0 && sel.length < allIds.length; }}
                  onChange={(e) => setSel(e.target.checked ? allIds : [])} />Chọn tất cả công trình
              </label>
              {c.sites.items.length > BULK_STAGE_MAX_SITES && <span className="text-xs text-muted">Chỉ chọn tối đa {BULK_STAGE_MAX_SITES} công trình mỗi lần.</span>}
            </div>
            {sel.length > 0 && <BulkStageBar customerId={c.id} selected={c.sites.items.filter((s) => sel.includes(s.id))} onDone={() => setSel([])} />}
          </div>
        )}
        <DataTable caption="Công trình của khách hàng" columns={columns} rows={c.sites.items} rowKey={(s) => s.id} emptyTitle="Khách hàng chưa có công trình." />
      </Card>
      <SuggestionsList customerId={c.id} hideWhenEmpty showCustomer={false} />
      <JourneySection customerId={c.id} />
      {editing && <CustomerForm customer={c} onClose={() => setEditing(false)} onSaved={() => setEditing(false)} />}
    </div>
  );
}
