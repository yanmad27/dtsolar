'use client';
import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Paperclip, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  CUSTOMER_ACTIVITY_FILE_ENTITY, CUSTOMER_ACTIVITY_LABELS, CustomerActivityPermission, SITE_LIFECYCLE_LABELS,
  type CustomerActivityDto, type JourneyEventDto, type JourneySiteDto,
} from '@dt/shared';
import { AttachmentList, Badge, Button, Card, EmptyState, ErrorState, LoadingSkeleton, Select, StatusBadge, Timeline, formatVnInstant, usePermission, useToast, type TimelineItem, type Tone } from '@/core';
import { errorStateProps } from '@/lib/api/errors';
import { useAuth } from '@/lib/api/auth';
import { useCustomerJourney, useDeleteActivity } from '@/lib/api/hooks';
import { ActivityDialog } from './ActivityDialog';
import { QuickActivity } from './QuickActivity';
import { QuickAdvance } from './QuickAdvance';
import { StageLine } from './StageLine';
import { stageCells, visibleEvents } from './journeyLogic';

const kindTone: Record<JourneyEventDto['kind'], Tone> = { site_created: 'success', stage_changed: 'success', commissioned: 'success', alert: 'warning', ticket: 'info', activity: 'neutral' };
const sevTone: Record<string, Tone> = { cao: 'danger', trung_binh: 'warning', thap: 'info' };

/** Compact stage stepper: per-stage date; "~" + tooltip "ước tính" when estimated, "—" when unknown. */
export function StageStrip({ site }: { site: Pick<JourneySiteDto, 'lifecycleStage' | 'stageDates'> }) {
  const cells = stageCells(site.lifecycleStage, site.stageDates);
  return (
    <ol className="m-0 flex list-none gap-1 p-0" aria-label="Các giai đoạn của công trình">
      {cells.map((c) => (
        <li key={c.stage} data-state={c.state} aria-current={c.state === 'current' ? 'step' : undefined}
          className={`min-w-0 flex-1 rounded-lg border px-2 py-1.5 text-center ${c.state === 'current' ? 'border-brand-600 bg-brand-50' : c.state === 'done' ? 'border-brand-100 bg-white' : 'border-line bg-white'}`}>
          <div className={`text-[11px] leading-4 ${c.state === 'todo' ? 'text-muted' : 'font-semibold text-ink'}`}>{c.label}</div>
          <div className="text-[11px] leading-4 text-muted" title={c.estimated ? 'ước tính' : undefined}>{c.at}</div>
        </li>
      ))}
    </ol>
  );
}

function SiteCard({ site }: { site: JourneySiteDto }) {
  return (
    <div className="rounded-card border border-line bg-surface p-4 shadow-card" data-testid="journey-site">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="font-semibold text-ink">{site.name}</span>
        {site.code && <span className="text-sm text-muted">{site.code}</span>}
        <Badge tone="success">{SITE_LIFECYCLE_LABELS[site.lifecycleStage]}</Badge>
        {site.telemetrySource === 'simulated' && <Badge tone="warning">mô phỏng</Badge>}
        <span className="flex-1" />
        <Link href={site.projectPath} className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline">Mở công trình <ArrowRight size={14} /></Link>
      </div>
      {site.isDraft ? <StageStrip site={site} /> : <StageLine siteId={site.id} siteName={site.name} lifecycleStage={site.lifecycleStage} stageDates={site.stageDates} />}
      {!site.isDraft && <div className="mt-3"><QuickAdvance siteId={site.id} siteName={site.name} current={site.lifecycleStage} stageDates={site.stageDates} /></div>}
      {stageCells(site.lifecycleStage, site.stageDates).some((c) => c.estimated) && <p className="mt-2 text-xs text-muted">~ ngày ước tính (chưa có lịch sử chuyển giai đoạn).</p>}
    </div>
  );
}

function EventBody({ ev, customerId, canWrite, userId, onEdit }: { ev: JourneyEventDto; customerId: string; canWrite: boolean; userId?: string; onEdit: (id: string) => void }) {
  const [files, setFiles] = useState(false);
  const del = useDeleteActivity(customerId);
  const { toast } = useToast();
  const activityId = ev.ref.activityId;
  const mine = canWrite && ev.kind === 'activity' && ev.source !== 'demo' && !!ev.actor && ev.actor.id === userId;
  return (
    <div className="space-y-1">
      {ev.detail && ev.kind !== 'ticket' && <p className="whitespace-pre-line text-sm text-ink/80">{ev.detail}</p>}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        {ev.kind === 'ticket' && ev.detail && <span>{ev.detail}</span>}
        {ev.actor && <span>bởi {ev.actor.fullName}</span>}
        {ev.kind === 'activity' && activityId && (
          <button type="button" className="inline-flex items-center gap-1 text-brand-700 hover:underline" aria-expanded={files} onClick={() => setFiles((v) => !v)}><Paperclip size={12} aria-hidden="true" />Tệp đính kèm</button>
        )}
        {mine && activityId && (
          <>
            <button type="button" aria-label="Sửa hoạt động" className="rounded p-1 hover:text-ink" onClick={() => onEdit(activityId)}><Pencil size={14} aria-hidden="true" /></button>
            <button type="button" aria-label="Xóa hoạt động" className="rounded p-1 hover:text-sev-high" disabled={del.isPending}
              onClick={() => { if (window.confirm('Xóa hoạt động này?')) del.mutate(activityId, { onSuccess: () => toast({ title: 'Đã xóa hoạt động', tone: 'success' }), onError: () => toast({ title: 'Không xóa được hoạt động', tone: 'error' }) }); }}><Trash2 size={14} aria-hidden="true" /></button>
          </>
        )}
      </div>
      {files && activityId && <AttachmentList entityType={CUSTOMER_ACTIVITY_FILE_ENTITY} entityId={activityId} defaultOpen className="mt-1 bg-white" />}
    </div>
  );
}

function eventTitle(ev: JourneyEventDto) {
  const chips: React.ReactNode[] = [];
  if (ev.kind === 'activity' && ev.meta.activityType) chips.push(<Badge key="t" tone="neutral" size="sm">{CUSTOMER_ACTIVITY_LABELS[ev.meta.activityType]}</Badge>);
  if (ev.kind === 'alert' && ev.meta.severity) chips.push(<StatusBadge key="s" kind="severity" value={ev.meta.severity} size="sm" />);
  if (ev.kind === 'ticket' && ev.meta.status) chips.push(<StatusBadge key="k" kind="ticket" value={ev.meta.status} size="sm" />);
  if (ev.source === 'demo' || ev.simulated) chips.push(<Badge key="d" tone="warning" size="sm">mô phỏng</Badge>);
  // Stage events: one clean "A → B" (the API title also embeds the transition + site name, so it is not repeated).
  const title = ev.kind === 'stage_changed' && ev.meta.toStage
    ? (ev.meta.fromStage
      ? <span className="inline-flex items-center gap-1.5">Chuyển giai đoạn: {SITE_LIFECYCLE_LABELS[ev.meta.fromStage]} <ArrowRight size={14} aria-hidden="true" /> {SITE_LIFECYCLE_LABELS[ev.meta.toStage]}</span>
      : <span>Bắt đầu giai đoạn {SITE_LIFECYCLE_LABELS[ev.meta.toStage]}</span>)
    : ev.title;
  return <span className="flex flex-wrap items-center gap-2">{title}{chips}</span>;
}

export function JourneySection({ customerId }: { customerId: string }) {
  const q = useCustomerJourney(customerId);
  const canWrite = usePermission(CustomerActivityPermission.WRITE);
  const { user } = useAuth();
  const [siteFilter, setSiteFilter] = useState('');
  const [dialog, setDialog] = useState<{ activity?: CustomerActivityDto } | null>(null);
  const [editId, setEditId] = useState<string | null>(null);

  const addButton = canWrite && q.data ? <Button size="sm" onClick={() => setDialog({})}><Plus size={14} aria-hidden="true" />Thêm hoạt động</Button> : undefined;
  return (
    <Card title="Hành trình khách hàng" actions={addButton}>
      {q.isPending ? <LoadingSkeleton lines={4} /> : q.error || !q.data ? <ErrorState message="Không tải được hành trình khách hàng." {...errorStateProps(q.error)} onRetry={() => void q.refetch()} /> : (() => {
        const j = q.data;
        const events = visibleEvents(j.events, siteFilter);
        const siteName = new Map(j.sites.map((s) => [s.id, s.name]));
        const items: TimelineItem[] = events.map((ev) => ({
          id: ev.key, date: formatVnInstant(new Date(ev.occurredAt)), tone: ev.kind === 'alert' && ev.meta.severity ? sevTone[ev.meta.severity] ?? 'warning' : kindTone[ev.kind],
          title: <>{eventTitle(ev)}{j.sites.length > 1 && ev.siteId && siteName.get(ev.siteId) && ev.kind !== 'site_created' && ev.kind !== 'commissioned' ? <span className="ml-2 text-xs font-normal text-muted">{siteName.get(ev.siteId)}</span> : null}</>,
          body: <EventBody ev={ev} customerId={customerId} canWrite={canWrite} userId={user?.id} onEdit={setEditId} />,
        }));
        const editing = editId ? (() => { const e = j.events.find((x) => x.ref.activityId === editId); return e ? toActivity(e, customerId) : null; })() : null;
        return (
          <div className="space-y-4">
            {j.sites.length === 0 ? <EmptyState title="Khách hàng chưa có công trình." /> : <div className="space-y-3">{j.sites.map((s) => <SiteCard key={s.id} site={s} />)}</div>}
            <div className="flex items-end justify-between gap-3">
              <h3 className="text-sm font-semibold text-ink">Dòng thời gian</h3>
              {j.sites.length > 1 && <Select id="journey-site" label="Công trình" placeholder="Tất cả công trình" options={j.sites.map((s) => ({ value: s.id, label: s.name }))} value={siteFilter} onChange={(e) => setSiteFilter(e.target.value)} />}
            </div>
            {(() => { const target = j.sites.find((x) => x.id === siteFilter) ?? (j.sites.length === 1 ? j.sites[0] : undefined); return <div className="space-y-1"><QuickActivity key={target?.id ?? 'all'} customerId={customerId} siteId={target?.id ?? null} stage={target?.lifecycleStage} />{canWrite && <p className="text-xs text-muted" data-testid="quick-activity-scope">{target ? `Áp dụng cho công trình: ${target.name}` : 'Áp dụng cho: cấp khách hàng (không gắn công trình). Chọn công trình ở bên trên để gắn vào công trình.'}</p>}</div>; })()}
            {items.length === 0 ? <EmptyState title="Chưa có sự kiện nào." description="Thêm hoạt động để bắt đầu ghi lại hành trình." /> : <Timeline items={items} />}
            {j.truncated && <p className="text-xs text-muted">Chỉ hiển thị các sự kiện gần nhất; một số sự kiện cũ hơn đã được ẩn.</p>}
            {dialog && <ActivityDialog customerId={customerId} sites={j.sites} onClose={() => setDialog(null)} />}
            {editing && <ActivityDialog customerId={customerId} sites={j.sites} activity={editing} onClose={() => setEditId(null)} />}
          </div>
        );
      })()}
    </Card>
  );
}

/** Rebuilds the activity row from its journey event for the edit dialog (the journey carries everything editable). */
function toActivity(ev: JourneyEventDto, customerId: string): CustomerActivityDto {
  return {
    id: ev.ref.activityId!, customerId, siteId: ev.siteId, type: ev.meta.activityType ?? 'ghi_chu', occurredAt: ev.occurredAt, note: ev.detail,
    source: ev.source === 'demo' ? 'demo' : 'manual', actor: ev.actor, createdAt: ev.occurredAt, updatedAt: ev.occurredAt,
  };
}
