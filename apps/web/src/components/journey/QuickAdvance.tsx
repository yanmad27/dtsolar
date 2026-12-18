'use client';
import { useState, type ReactNode } from 'react';
import { SITE_LIFECYCLE_LABELS, SiteStagePermission, type SiteLifecycleStage, type SiteStageDates, type SiteStageTransitionWithActivityInput } from '@dt/shared';
import { Button, Can, DatePicker, formatVnDate, useToast, vnDateOf } from '@/core';
import { HttpError } from '@/lib/api/client';
import { useStageTransition } from '@/lib/api/hooks';
import { LogActivityCheckbox, recordedToast, useLogActivity } from './LogActivityOption';
import { flushPendingStage } from './pendingStage';
import { StageTransitionDialog } from './StageTransitionDialog';
import { dayToIso, latestStageEntry, nextLifecycleStage, realToday } from './journeyLogic';

const NOTE_MAX = 500;

/** One-click note templates keyed by the TARGET stage. */
export const STAGE_NOTE_TEMPLATES: Partial<Record<SiteLifecycleStage, string[]>> = {
  khao_sat: ['Đã khảo sát hiện trường', 'Đã có số liệu mái và tải điện'],
  bao_gia: ['Đã gửi báo giá cho khách', 'Khách đã chốt phương án'],
  lap_dat: ['Đã ký hợp đồng, bắt đầu lắp đặt', 'Vật tư đã về công trình'],
  van_hanh: ['Đã nghiệm thu, đưa vào vận hành', 'Đã đấu nối và hòa lưới'],
  bao_tri: ['Chuyển sang bảo trì định kỳ', 'Có sự cố cần bảo trì'],
};

export interface QuickAdvanceProps {
  siteId: string;
  siteName: string;
  current: SiteLifecycleStage | null | undefined;
  stageDates?: SiteStageDates | null;
  isDraft?: boolean;
  /** Final say on the request body (add fields later without touching the form). */
  buildPayload?: (base: SiteStageTransitionWithActivityInput) => SiteStageTransitionWithActivityInput;
  /** Extra fields rendered inside the confirm panel, above the buttons. */
  extra?: ReactNode;
  /** Called after a successful transition. */
  onDone?: () => void;
}

/** "Chuyển sang <next>" with an inline confirm panel (date + note templates), plus "Chuyển giai đoạn" (secondary) for the full dialog (skip/backward). Gated by `sites:stage_write`. */
export function QuickAdvance({ siteId, siteName, current, stageDates, isDraft, buildPayload, extra, onDone }: QuickAdvanceProps) {
  const mutation = useStageTransition(siteId);
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  const [date, setDate] = useState<string | null>(null); // null = untouched → real today
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const next = nextLifecycleStage(current);
  const log = useLogActivity(next);
  if (isDraft) return null;
  const day = date ?? realToday();
  const latest = latestStageEntry(stageDates);
  const minDay = latest?.day ?? null;
  const templates = (next && STAGE_NOTE_TEMPLATES[next]) ?? [];

  function close() { setOpen(false); setDate(null); setNote(''); setError(null); }

  async function confirm() {
    if (!next) return;
    setError(null);
    const flushed = await flushPendingStage(siteId); // a pending one-click advance is saved first
    if (flushed?.to === next) { // already recorded by the one-click line: do not post the same stage again (409)
      toast({ title: `Đã ghi nhận giai đoạn ${SITE_LIFECYCLE_LABELS[next]}`, description: note.trim() || log.activity ? 'Ghi chú/hoạt động chưa được lưu; hãy thêm bằng "Thêm hoạt động".' : undefined, tone: 'info' });
      close(); onDone?.(); return;
    }
    if (!day) { setError('Vui lòng nhập ngày hợp lệ (dd/MM/yyyy).'); return; }
    const flushedDay = flushed ? vnDateOf(new Date(flushed.enteredAt)) : null;
    const floor = flushedDay && (!minDay || flushedDay > minDay) ? flushedDay : minDay;
    if (floor && day < floor) { setError(`Ngày chuyển không được trước ${formatVnDate(floor)} (mốc giai đoạn gần nhất).`); return; }
    const latestIso = flushed && floor === flushedDay ? flushed.enteredAt : latest?.iso;
    const base: SiteStageTransitionWithActivityInput = { toStage: next, enteredAt: latestIso && day === floor ? latestIso : dayToIso(day), note: note.trim() || null, ...(log.activity ? { activity: log.activity } : {}) };
    try {
      await mutation.mutateAsync(buildPayload ? buildPayload(base) : base);
      toast({ title: recordedToast(SITE_LIFECYCLE_LABELS[next], !!base.activity), tone: 'success' });
      close();
      onDone?.();
    } catch (err) {
      setError(err instanceof HttpError ? (err.status === 409 ? err.message || 'Công trình đã ở giai đoạn này.' : err.details?.join('; ') ?? err.message) : 'Không chuyển được giai đoạn. Vui lòng thử lại.');
    }
  }

  return (
    <Can permission={SiteStagePermission.WRITE}>
      <div className="space-y-3" data-testid="quick-advance">
        <div className="flex flex-wrap items-center gap-2">
          {next && <Button size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>Chuyển sang {SITE_LIFECYCLE_LABELS[next]}</Button>}
          <Button size="sm" variant="secondary" onClick={() => setFull(true)}>Chuyển giai đoạn</Button>
        </div>
        {open && next && (
          <div className="space-y-3 rounded-xl border border-line-card bg-surface p-3" role="group" aria-label={`Chuyển sang ${SITE_LIFECYCLE_LABELS[next]}`}>
            <div className="flex flex-wrap items-end gap-3">
              <DatePicker id={`quick-date-${siteId}`} label="Ngày chuyển" value={day} onChange={setDate} hint={minDay ? `Không sớm hơn ${formatVnDate(minDay)}.` : undefined} />
              <div className="min-w-[220px] flex-1">
                <label htmlFor={`quick-note-${siteId}`} className="mb-1 block text-sm font-medium text-ink">Ghi chú (tùy chọn)</label>
                <input id={`quick-note-${siteId}`} type="text" value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)}
                  className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand-600 focus:outline-none" />
              </div>
            </div>
            {templates.length > 0 && (
              <div className="flex flex-wrap gap-2" aria-label="Ghi chú mẫu">
                {templates.map((t) => <button key={t} type="button" onClick={() => setNote(t)} className="rounded-full border border-line px-3 py-1 text-xs text-ink hover:border-brand-600 hover:bg-brand-50">{t}</button>)}
              </div>
            )}
            <LogActivityCheckbox id={`quick-log-${siteId}`} stage={next} checked={log.checked} onChange={log.setChecked} allowed={log.allowed} />
            {extra}
            {error && <p role="alert" className="text-sm text-sev-high">{error}</p>}
            <div className="flex gap-2">
              <Button size="sm" loading={mutation.isPending} disabled={mutation.isPending} onClick={() => void confirm()}>Xác nhận</Button>
              <Button size="sm" variant="secondary" onClick={close}>Hủy</Button>
            </div>
          </div>
        )}
      </div>
      {full && <StageTransitionDialog siteId={siteId} siteName={siteName} current={current} stageDates={stageDates} defaultStage={next} onClose={() => setFull(false)} />}
    </Can>
  );
}
