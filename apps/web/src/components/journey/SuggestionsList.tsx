'use client';
import { useState } from 'react';
import Link from 'next/link';
import { Lightbulb } from 'lucide-react';
import { CUSTOMER_ACTIVITY_LABELS, SITE_LIFECYCLE_LABELS, SITE_LIFECYCLE_STAGES, CustomerActivityPermission, CustomerPermission, SitePermission, SiteStagePermission, type JourneySuggestionDto, type JourneySuggestionsQuery } from '@dt/shared';
import { Badge, Button, Card, Can, ErrorState, LoadingSkeleton, usePermission, useToast } from '@/core';
import { errorStateProps } from '@/lib/api/errors';
import { HttpError } from '@/lib/api/client';
import { useJourneySuggestions, useStageTransition } from '@/lib/api/hooks';
import { ActivityDialog } from './ActivityDialog';
import { activityTypeForStage, useLogActivity } from './LogActivityOption';
import { flushPendingStage } from './pendingStage';
import { StageTransitionDialog } from './StageTransitionDialog';
import { dayToIso, realToday } from './journeyLogic';

const NOTE_MAX = 500;
const stageLabel = (s?: string) => (s ? SITE_LIFECYCLE_LABELS[s as keyof typeof SITE_LIFECYCLE_LABELS] ?? s : '—');
const nextStage = (s?: JourneySuggestionDto['currentStage']) => { const i = s ? SITE_LIFECYCLE_STAGES.indexOf(s) : -1; return i >= 0 ? SITE_LIFECYCLE_STAGES[i + 1] : undefined; };

export function SuggestionCard({ s, showCustomer = true }: { s: JourneySuggestionDto; showCustomer?: boolean }) {
  const [dialog, setDialog] = useState<'stage' | 'activity' | null>(null);
  const transition = useStageTransition(s.siteId ?? '');
  const { toast } = useToast();
  const next = nextStage(s.currentStage);
  const log = useLogActivity(s.suggestedStage);
  const subject = [showCustomer ? s.customerName : null, s.siteName].filter(Boolean).join(' · ');

  async function confirm() {
    if (!s.siteId || !s.suggestedStage) return;
    try {
      const flushed = await flushPendingStage(s.siteId);
      if (flushed?.to !== s.suggestedStage) await transition.mutateAsync({ toStage: s.suggestedStage, enteredAt: dayToIso(realToday()), note: s.reason.slice(0, NOTE_MAX), ...(log.activity ? { activity: log.activity } : {}) });
      if (flushed?.to === s.suggestedStage) toast({ title: `Đã ghi nhận giai đoạn ${stageLabel(s.suggestedStage)}`, description: 'Lý do/hoạt động chưa được lưu; hãy thêm bằng "Thêm hoạt động".', tone: 'info' });
      else toast({ title: `Đã chuyển ${s.siteName ?? 'công trình'} sang giai đoạn ${stageLabel(s.suggestedStage)}`, tone: 'success' });
    } catch (err) {
      toast({ title: 'Không chuyển được giai đoạn', description: err instanceof HttpError ? err.message : 'Vui lòng thử lại.', tone: 'error' });
    }
  }

  let headline: string;
  if (s.kind === 'stage') headline = `Đề xuất: chuyển sang ${stageLabel(s.suggestedStage)}`;
  else if (s.kind === 'stuck_stage') headline = `Đã ở giai đoạn ${stageLabel(s.currentStage)} ${s.days ?? 0} ngày`;
  else headline = `Chưa có hoạt động ${s.days ?? 0} ngày`;

  return (
    <li data-testid="suggestion" className="rounded-xl border border-line-card bg-surface px-3 py-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs text-muted">{subject}{s.customerCode && showCustomer ? ` · ${s.customerCode}` : ''}</p>
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">{headline}{s.simulated && <Badge tone="warning" size="sm">mô phỏng</Badge>}</p>
          <p className="text-xs text-muted">{s.reason}</p>
          {s.kind === 'stage' && s.evidence.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-xs text-ink">{s.evidence.map((e) => <li key={e.label}><span className="text-muted">{e.label}:</span> {e.value}</li>)}</ul>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {s.kind === 'stage' && (
            <>
              <Can permission={SiteStagePermission.WRITE}>
                {log.allowed && s.suggestedStage && <label className="flex items-center gap-1 text-xs text-muted" title={`Ghi nhật ký: ${CUSTOMER_ACTIVITY_LABELS[activityTypeForStage(s.suggestedStage)]}`}><input type="checkbox" className="size-3.5 accent-brand-600" checked={log.checked} onChange={(e) => log.setChecked(e.target.checked)} />+ ghi nhật ký</label>}
                <Button size="sm" loading={transition.isPending} onClick={() => void confirm()}>Xác nhận</Button>
              </Can>
              {s.siteId && <Link href={`/projects/${s.siteId}`} className="text-sm font-medium text-brand-700 hover:underline">Chi tiết</Link>}
            </>
          )}
          {s.kind === 'stuck_stage' && s.siteId && (
            <>
              {next && <Can permission={SiteStagePermission.WRITE}><Button size="sm" variant="secondary" onClick={() => setDialog('stage')}>Chuyển sang {stageLabel(next)}</Button></Can>}
              <Can permission={CustomerActivityPermission.WRITE}><Button size="sm" variant="secondary" onClick={() => setDialog('activity')}>Ghi hoạt động</Button></Can>
              <Link href={`/projects/${s.siteId}`} className="text-sm font-medium text-brand-700 hover:underline">Chi tiết</Link>
            </>
          )}
          {s.kind === 'no_activity' && <Can permission={CustomerActivityPermission.WRITE}><Button size="sm" variant="secondary" onClick={() => setDialog('activity')}>Ghi hoạt động{s.suggestedActivityType ? ` (${CUSTOMER_ACTIVITY_LABELS[s.suggestedActivityType]})` : ''}</Button></Can>}
        </div>
      </div>
      {dialog === 'stage' && s.siteId && <StageTransitionDialog siteId={s.siteId} siteName={s.siteName ?? ''} current={s.currentStage} defaultStage={next} onClose={() => setDialog(null)} />}
      {dialog === 'activity' && <ActivityDialog customerId={s.customerId} sites={s.siteId ? [{ id: s.siteId, name: s.siteName ?? '', code: null }] : []} defaultType={s.suggestedActivityType} defaultSiteId={s.siteId} onClose={() => setDialog(null)} />}
    </li>
  );
}

/** "Cần cập nhật" card: suggestions/reminders for the given scope. Renders nothing without customers:read + sites:read (and, with `hideWhenEmpty`, when there is nothing to do). */
export function SuggestionsList({ customerId, siteId, limit, hideWhenEmpty = false, showCustomer = true, title = 'Cần cập nhật', className }: JourneySuggestionsQuery & { hideWhenEmpty?: boolean; showCustomer?: boolean; title?: string; className?: string }) {
  const allowed = usePermission([CustomerPermission.READ, SitePermission.READ], 'all');
  const q = useJourneySuggestions({ customerId, siteId, limit });
  if (!allowed) return null;
  if (q.isPending) return hideWhenEmpty ? null : <Card title={title} icon={<Lightbulb size={18} />} className={className}><LoadingSkeleton lines={2} /></Card>;
  if ((q.error || !q.data) && hideWhenEmpty) return null;
  if (q.error || !q.data) return <Card title={title} icon={<Lightbulb size={18} />} className={className}><ErrorState message="Không tải được danh sách cần cập nhật." {...errorStateProps(q.error)} onRetry={() => void q.refetch()} /></Card>;
  const { items, total } = q.data;
  if (items.length === 0 && hideWhenEmpty) return null;
  return (
    <Card title={title} icon={<Lightbulb size={18} />} badge={total > 0 ? <Badge tone="warning" size="sm">{total}</Badge> : undefined} className={className}>
      {items.length === 0 ? <p className="text-sm text-muted">Không có mục nào cần cập nhật.</p> : (
        <ul className="space-y-2" aria-label={title}>{items.map((s) => <SuggestionCard key={s.id} s={s} showCustomer={showCustomer} />)}</ul>
      )}
      {total > items.length && <p className="mt-2 text-xs text-muted">Hiển thị {items.length}/{total} mục.</p>}
    </Card>
  );
}
