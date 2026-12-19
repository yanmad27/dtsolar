'use client';
import { SuggestionsList } from '@/components/journey/SuggestionsList';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Activity } from 'lucide-react';
import {
  PermissionCode, SitePermission, CONNECTOR_VENDOR_LABELS, SITE_LIFECYCLE_STAGES, SITE_STATUS_LABELS,
  type AlertDto, type SiteStatus, type TicketDto,
} from '@dt/shared';
import { AttachmentList, Badge, Can, usePermission, Card, DataTable, EmptyState, ErrorState, LoadingSkeleton, PageHeader, Stepper, StatusBadge, formatDate, formatMWp, formatNumber, type Column } from '@/core';
import { TraceIdLine } from '@/core/feedback/TraceId';
import { SiteConnectionCard } from '@/components/integrations/SiteConnectionCard';
import { SimulateDropCard } from '@/components/integrations/SimulateDropCard';
import { VendorBadges } from '@/components/monitoring/VendorBadges';
import { HttpError } from '@/lib/api/client';
import { errorStateProps, traceIdOf } from '@/lib/api/errors';
import { useAlerts, useSiteDetail, useTicketList } from '@/lib/api/hooks';
import { StageLine } from '@/components/journey/StageLine';
import { QuickAdvance } from '@/components/journey/QuickAdvance';
import { SiteActivityCard } from '@/components/journey/SiteActivityCard';
import { deriveLifecycleSteps } from './lifecycleLogic';

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><dt className="text-xs text-muted">{label}</dt><dd className="mt-0.5 text-sm font-medium text-ink">{children}</dd></div>;
}
const link = 'font-medium text-brand-700 hover:underline';
const dt = (iso: string) => formatDate(new Date(iso));

const alertColumns: Column<AlertDto>[] = [
  { key: 'severity', header: 'Mức độ', cell: (a) => <StatusBadge kind="severity" value={a.severity} size="sm" /> },
  { key: 'title', header: 'Cảnh báo', cell: (a) => <Link href={`/alerts-analysis?alert=${a.id}`} className={link}>{a.title}</Link> },
  { key: 'detectedAt', header: 'Phát hiện', cell: (a) => dt(a.detectedAt) },
  { key: 'simulated', header: 'Nguồn', cell: (a) => (a.simulated ? <Badge tone="warning">mô phỏng</Badge> : '—') },
];
const ticketColumns: Column<TicketDto>[] = [
  { key: 'code', header: 'Mã', cell: (t) => <Link href={`/maintenance?ticket=${t.id}`} className={link}>{t.code}</Link> },
  { key: 'title', header: 'Tiêu đề', cell: (t) => t.title },
  { key: 'status', header: 'Trạng thái', cell: (t) => <StatusBadge kind="ticket" value={t.status} size="sm" /> },
  { key: 'createdAt', header: 'Tạo lúc', cell: (t) => dt(t.createdAt) },
];

export default function ProjectHubPage() {
  const { id } = useParams<{ id: string }>();
  const siteId = id ?? '';
  const site = useSiteDetail(siteId);
  const canAlerts = usePermission(PermissionCode.ALERTS_READ);
  const canTickets = usePermission(PermissionCode.TICKETS_READ);
  const alerts = useAlerts({ siteId, page: 1, pageSize: 5, sort: 'detectedAt', order: 'desc' }, canAlerts);
  // No range = every ticket. Earliest one feeds the stepper "Bảo trì" date; the card shows the 8 latest. Both off without tickets:read.
  const firstTicket = useTicketList(canTickets ? { siteId, sort: 'createdAt', order: 'asc', pageSize: 1 } : null);
  const tickets = useTicketList(canTickets ? { siteId, sort: 'createdAt', order: 'desc', pageSize: 8 } : null);
  const back = <Link href="/projects" className="inline-flex items-center gap-1 text-sm text-brand-700 hover:underline"><ArrowLeft size={16} /> Danh sách công trình</Link>;

  if (site.isPending) return <div className="space-y-4">{back}<LoadingSkeleton lines={6} /></div>;
  if (site.error instanceof HttpError && site.error.status === 404) {
    return <div className="space-y-4">{back}<EmptyState title="Không tìm thấy công trình" description="Công trình không tồn tại hoặc đã bị xóa." />{traceIdOf(site.error) && <TraceIdLine traceId={traceIdOf(site.error)!} />}</div>;
  }
  if (site.error || !site.data) return <div className="space-y-4">{back}<ErrorState message="Không tải được thông tin công trình." {...errorStateProps(site.error)} onRetry={() => void site.refetch()} /></div>;

  const s = site.data;
  const latestTickets = tickets.data?.items ?? [];
  const { steps, note } = deriveLifecycleSteps(s, firstTicket.data?.items[0]?.createdAt);
  const hasEstimate = steps.some((st) => st.at?.startsWith('~'));
  const inverters = s.devices.filter((d) => d.type === 'inverter');
  const simulated = s.telemetrySource !== 'vendor';

  return (
    <div className="space-y-4">
      {back}
      <PageHeader title={s.name} description={s.code ?? undefined} actions={<Link href={`/sites/${s.id}/monitoring`} className={`${link} inline-flex items-center gap-1`}><Activity size={16} /> Xem giám sát</Link>} />
      <div className="flex gap-2"><Badge>{SITE_STATUS_LABELS[s.status as SiteStatus] ?? s.status}</Badge>{simulated && <Badge tone="warning">mô phỏng</Badge>}</div>

      <Card title="Khách hàng">
        <p className="text-sm"><Link href={`/customers/${s.customer.id}`} className={link}>{s.customer.name}</Link> <span className="text-muted">· {s.customer.code}{s.customer.province ? ` · ${s.customer.province}` : ''}</span></p>
      </Card>

      <Card title="Vòng đời công trình">
        {s.isDraft ? <Stepper steps={steps} /> : <StageLine siteId={s.id} siteName={s.name} lifecycleStage={s.lifecycleStage} stageDates={s.stageDates} fallbackAt={Object.fromEntries(SITE_LIFECYCLE_STAGES.map((st, i) => [st, steps[i]?.at ?? null]))} />}
        {!s.isDraft && <div className="mt-3"><QuickAdvance siteId={s.id} siteName={s.name} current={s.lifecycleStage} stageDates={s.stageDates} /></div>}
        {hasEstimate && <p className="mt-3 text-xs text-muted">~ ngày ước tính (chưa có lịch sử chuyển giai đoạn).</p>}
        {note && <p className="mt-3 text-sm text-muted">{note}</p>}
      </Card>

      {!s.isDraft && <SiteActivityCard customerId={s.customer.id} siteId={s.id} stage={s.lifecycleStage} />}

      <SuggestionsList siteId={s.id} hideWhenEmpty showCustomer={false} />

      <Card title="Công trình">
        <dl className="grid grid-cols-3 gap-4">
          <Info label="Công suất">{formatMWp(s.capacityKwp / 1000)}</Info>
          <Info label="Nhà cung cấp (connector)"><VendorBadges vendors={s.vendors} /></Info>
          <Info label="Kết nối">{s.connectionStatus === 'da_ket_noi' ? 'Đã kết nối' : 'Chưa kết nối'}</Info>
          <Info label="Địa chỉ">{s.address ?? '—'}</Info>
          <Info label="Khu vực">{s.province ?? '—'}</Info>
          <Info label="Ngày vận hành">{s.commissioningDate ? formatDate(s.commissioningDate) : '—'}</Info>
        </dl>
        <h3 className="mb-2 mt-4 text-sm font-semibold text-ink">Inverter ({formatNumber(inverters.length)})</h3>
        <DataTable<(typeof inverters)[number]> caption="Inverter của công trình" rowKey={(d) => d.id} rows={inverters} emptyTitle="Chưa có inverter."
          columns={[
            { key: 'vendor', header: 'Hãng', cell: (d) => CONNECTOR_VENDOR_LABELS[d.vendor] ?? d.vendor },
            { key: 'model', header: 'Model', cell: (d) => d.model ?? '—' },
            { key: 'serial', header: 'Serial', cell: (d) => d.serial },
            { key: 'ratedKw', header: 'Công suất định mức', align: 'right', cell: (d) => (d.ratedKw == null ? '—' : `${formatNumber(d.ratedKw)} kW`) },
          ]} />
      </Card>

      {!s.isDraft && <Can permission={SitePermission.READ}><SiteConnectionCard key={s.id} siteId={s.id} connectorVendor={s.connectorVendor} /></Can>}
      {!s.isDraft && simulated && <SimulateDropCard siteId={s.id} />}

      <Can permission={PermissionCode.ALERTS_READ}>
        <Card title="Cảnh báo" actions={<Link href={`/alerts-analysis?siteId=${siteId}`} className={link}>Tất cả cảnh báo</Link>}>
          {alerts.isPending ? <LoadingSkeleton lines={3} /> : alerts.error ? <ErrorState message="Không tải được cảnh báo." {...errorStateProps(alerts.error)} onRetry={() => void alerts.refetch()} />
            : <DataTable caption="Cảnh báo của công trình" columns={alertColumns} rows={alerts.data?.items ?? []} rowKey={(a) => a.id} emptyTitle="Chưa có cảnh báo." />}
        </Card>
      </Can>

      <Can permission={PermissionCode.TICKETS_READ}>
        <Card title="Phiếu bảo trì" actions={<Link href={`/maintenance?siteId=${siteId}`} className={link}>Tất cả phiếu</Link>}>
          {tickets.isPending ? <LoadingSkeleton lines={3} /> : tickets.error ? <ErrorState message="Không tải được phiếu bảo trì." {...errorStateProps(tickets.error)} onRetry={() => void tickets.refetch()} />
            : <DataTable caption="Phiếu bảo trì của công trình" columns={ticketColumns} rows={latestTickets} rowKey={(t) => t.id} emptyTitle="Chưa có phiếu bảo trì." />}
        </Card>
      </Can>

      <Card title="Tài liệu">
        <AttachmentList entityType="site" entityId={s.id} upload={{ module: 'sites' }} defaultOpen />
      </Card>
    </div>
  );
}
