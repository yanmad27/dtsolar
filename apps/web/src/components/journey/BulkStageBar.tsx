'use client';
import { useState } from 'react';
import { BULK_STAGE_MAX_SITES, SITE_LIFECYCLE_LABELS, SITE_LIFECYCLE_STAGES, SiteStagePermission, type BulkStageTransitionInput, type SiteLifecycleStage } from '@dt/shared';
import { Button, Can, DatePicker, Select, useToast } from '@/core';
import { HttpError } from '@/lib/api/client';
import { useBulkStageTransition } from '@/lib/api/hooks';
import { LogActivityCheckbox, useLogActivity } from './LogActivityOption';
import { dayToIso, nextLifecycleStage, realToday } from './journeyLogic';
import { flushPendingStage } from './pendingStage';

export interface BulkSite { id: string; name: string; lifecycleStage?: SiteLifecycleStage | null }

/** Most common next stage among the selected sites (ties → earliest stage); '' when none has a next stage. */
export function commonNextStage(sites: BulkSite[]): SiteLifecycleStage | '' {
  const count = new Map<SiteLifecycleStage, number>();
  for (const s of sites) { const n = nextLifecycleStage(s.lifecycleStage); if (n) count.set(n, (count.get(n) ?? 0) + 1); }
  let best: SiteLifecycleStage | '' = '';
  for (const st of SITE_LIFECYCLE_STAGES) if ((count.get(st) ?? 0) > (best ? count.get(best) ?? 0 : 0)) best = st;
  return best;
}

/** Turns `"<siteId>: reason"` details into `"<site name>: reason"` lines. */
export function describeBulkConflicts(details: string[] | undefined, names: Map<string, string>): string[] {
  return (details ?? []).map((d) => {
    const i = d.indexOf(':');
    const id = i > 0 ? d.slice(0, i).trim() : '';
    return names.has(id) ? `${names.get(id)}:${d.slice(i + 1)}` : d;
  });
}

/** Toolbar shown when ≥1 site is selected: move them all to one stage (all-or-nothing). Gated by `sites:stage_write`. */
export function BulkStageBar({ customerId, selected, onDone }: { customerId: string; selected: BulkSite[]; onDone: () => void }) {
  const mutation = useBulkStageTransition(customerId);
  const { toast } = useToast();
  const [picked, setPicked] = useState<string | null>(null); // null = follow the most common next stage
  const [date, setDate] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const stage = (picked ?? commonNextStage(selected)) as SiteLifecycleStage | '';
  const log = useLogActivity(stage);
  const day = date ?? realToday();
  const tooMany = selected.length > BULK_STAGE_MAX_SITES;
  if (selected.length === 0) return null;

  async function confirm() {
    setError(null); setConflicts(null);
    if (!stage) { setError('Vui lòng chọn giai đoạn đích.'); return; }
    if (!day) { setError('Vui lòng nhập ngày hợp lệ (dd/MM/yyyy).'); return; }
    if (tooMany) { setError(`Chỉ chọn tối đa ${BULK_STAGE_MAX_SITES} công trình mỗi lần.`); return; }
    await Promise.all(selected.map((x) => flushPendingStage(x.id))); // save pending one-click advances first
    const body: BulkStageTransitionInput = { siteIds: selected.map((s) => s.id), toStage: stage, enteredAt: date !== null ? dayToIso(day) : new Date().toISOString(), ...(log.activity ? { logActivity: log.activity } : {}) };
    try {
      await mutation.mutateAsync(body);
      toast({ title: `Đã chuyển ${selected.length} công trình sang giai đoạn ${SITE_LIFECYCLE_LABELS[stage]}${log.activity ? ' và ghi nhật ký hoạt động' : ''}`, tone: 'success' });
      onDone();
    } catch (err) {
      if (err instanceof HttpError && err.status === 409) {
        setConflicts(describeBulkConflicts(err.details, new Map(selected.map((s) => [s.id, s.name]))));
        setError('Không có công trình nào được thay đổi. Hãy bỏ chọn các công trình dưới đây hoặc đổi giai đoạn rồi thử lại.');
      } else setError(err instanceof HttpError ? err.details?.join('; ') ?? err.message : 'Không chuyển được giai đoạn. Vui lòng thử lại.');
    }
  }

  return (
    <Can permission={SiteStagePermission.WRITE}>
      <div className="space-y-2 rounded-xl border border-brand-600/40 bg-brand-50 p-3" role="group" aria-label="Chuyển giai đoạn hàng loạt" data-testid="bulk-stage-bar">
        <div className="flex flex-wrap items-end gap-3">
          <span className="pb-2 text-sm font-semibold text-ink">Chuyển {selected.length} công trình sang</span>
          <Select id="bulk-stage" label="Giai đoạn" placeholder="Chọn giai đoạn" options={SITE_LIFECYCLE_STAGES.map((s) => ({ value: s, label: SITE_LIFECYCLE_LABELS[s] }))} value={stage} onChange={(e) => { setPicked(e.target.value); setConflicts(null); setError(null); }} />
          <DatePicker id="bulk-date" label="Ngày" value={day} onChange={setDate} />
          <div className="pb-2"><LogActivityCheckbox id="bulk-log" stage={stage} checked={log.checked} onChange={log.setChecked} allowed={log.allowed} label="Ghi nhật ký" /></div>
          <Button size="sm" loading={mutation.isPending} disabled={mutation.isPending || tooMany} onClick={() => void confirm()}>Xác nhận</Button>
          <Button size="sm" variant="secondary" onClick={onDone}>Bỏ chọn</Button>
        </div>
        {tooMany && <p className="text-sm text-sev-high">Chỉ chọn tối đa {BULK_STAGE_MAX_SITES} công trình mỗi lần.</p>}
        {error && <p role="alert" className="text-sm text-sev-high">{error}</p>}
        {conflicts && conflicts.length > 0 && <ul aria-label="Công trình không chuyển được" className="list-disc pl-5 text-sm text-sev-high">{conflicts.map((c) => <li key={c}>{c}</li>)}</ul>}
      </div>
    </Can>
  );
}
