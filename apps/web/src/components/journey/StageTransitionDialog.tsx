'use client';
import { useState, type FormEvent } from 'react';
import { SITE_LIFECYCLE_LABELS, SITE_LIFECYCLE_STAGES, SiteStagePermission, type SiteLifecycleStage, type SiteStageDates } from '@dt/shared';
import { Button, Can, DatePicker, Modal, Select, Textarea, formatVnDate, useToast, vnDateOf } from '@/core';
import { HttpError } from '@/lib/api/client';
import { useStageTransition } from '@/lib/api/hooks';
import { LogActivityCheckbox, recordedToast, useLogActivity } from './LogActivityOption';
import { flushPendingStage } from './pendingStage';
import { dayToIso, latestStageEntry, realToday } from './journeyLogic';

const FORM_ID = 'stage-transition-form';
const NOTE_MAX = 500;


export function StageTransitionDialog({ siteId, siteName, current, stageDates, defaultStage, onClose }: { siteId: string; siteName: string; current: SiteLifecycleStage | null | undefined; stageDates?: SiteStageDates | null; defaultStage?: SiteLifecycleStage; onClose: () => void }) {
  const mutation = useStageTransition(siteId);
  const { toast } = useToast();
  const [toStage, setToStage] = useState<string>(defaultStage ?? '');
  const [date, setDate] = useState<string | null>(null); // null = untouched → real today
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const log = useLogActivity(toStage as SiteLifecycleStage | '');
  const day = date ?? realToday();
  const latest = latestStageEntry(stageDates);
  const minDay = latest?.day ?? null;
  const options = SITE_LIFECYCLE_STAGES.map((s) => ({ value: s, label: SITE_LIFECYCLE_LABELS[s] + (s === current ? ' (hiện tại)' : '') }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!toStage) { setError('Vui lòng chọn giai đoạn đích.'); return; }
    const flushed = await flushPendingStage(siteId); // a pending one-click advance is saved first
    if (flushed?.to === toStage) { // already recorded: do not post the same stage again (409)
      toast({ title: `Đã ghi nhận giai đoạn ${SITE_LIFECYCLE_LABELS[flushed.to]}`, description: note.trim() || log.activity ? 'Ghi chú/hoạt động chưa được lưu; hãy thêm bằng "Thêm hoạt động".' : undefined, tone: 'info' });
      onClose(); return;
    }
    if (toStage === current) { setError('Công trình đang ở giai đoạn này.'); return; }
    if (!day) { setError('Vui lòng nhập ngày hợp lệ (dd/MM/yyyy).'); return; }
    const flushedDay = flushed ? vnDateOf(new Date(flushed.enteredAt)) : null;
    const floor = flushedDay && (!minDay || flushedDay > minDay) ? flushedDay : minDay;
    if (floor && day < floor) { setError(`Ngày chuyển không được trước ${formatVnDate(floor)} (mốc giai đoạn gần nhất).`); return; }
    const latestIso = flushed && floor === flushedDay ? flushed.enteredAt : latest?.iso;
    try {
      await mutation.mutateAsync({ toStage: toStage as SiteLifecycleStage, enteredAt: latestIso && day === floor ? latestIso : dayToIso(day), note: note.trim() || null, ...(log.activity ? { activity: log.activity } : {}) });
      toast({ title: recordedToast(SITE_LIFECYCLE_LABELS[toStage as SiteLifecycleStage], !!log.activity), tone: 'success' });
      onClose();
    } catch (err) {
      setError(err instanceof HttpError ? (err.status === 409 ? err.message || 'Công trình đã ở giai đoạn này.' : err.details?.join('; ') ?? err.message) : 'Không chuyển được giai đoạn. Vui lòng thử lại.');
    }
  }

  return (
    <Modal open onClose={onClose} title={`Chuyển giai đoạn · ${siteName}`}
      footer={<><Button variant="secondary" onClick={onClose}>Hủy</Button><Button type="submit" form={FORM_ID} loading={mutation.isPending}>Chuyển giai đoạn</Button></>}>
      <form id={FORM_ID} onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
        <Select id="stage-to" label="Giai đoạn mới" required options={options} value={toStage} onChange={(e) => setToStage(e.target.value)} />
        <DatePicker id="stage-date" label="Ngày chuyển" required value={day} onChange={setDate} hint={minDay ? `Không sớm hơn ${formatVnDate(minDay)}.` : undefined} />
        <Textarea id="stage-note" label="Ghi chú" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={NOTE_MAX} />
        <LogActivityCheckbox id="stage-log" stage={toStage as SiteLifecycleStage | ''} checked={log.checked} onChange={log.setChecked} allowed={log.allowed} />
        {error && <p role="alert" className="text-sm text-sev-high">{error}</p>}
      </form>
    </Modal>
  );
}

/** "Chuyển giai đoạn" button + dialog; renders nothing without `sites:stage_write`. */
export function StageTransitionButton({ siteId, siteName, current, stageDates, size = 'md' }: { siteId: string; siteName: string; current: SiteLifecycleStage | null | undefined; stageDates?: SiteStageDates | null; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState(false);
  return (
    <Can permission={SiteStagePermission.WRITE}>
      <Button variant="secondary" size={size} onClick={() => setOpen(true)}>Chuyển giai đoạn</Button>
      {open && <StageTransitionDialog siteId={siteId} siteName={siteName} current={current} stageDates={stageDates} onClose={() => setOpen(false)} />}
    </Can>
  );
}
