'use client';
import { useEffect, useRef, useState } from 'react';
import { SITE_LIFECYCLE_LABELS, SiteStagePermission, type SiteLifecycleStage, type SiteStageDates } from '@dt/shared';
import { Button, usePermission, useToast } from '@/core';
import { HttpError } from '@/lib/api/client';
import { useStageTransition } from '@/lib/api/hooks';
import { dayToIso, latestStageEntry, realToday, stageCells } from './journeyLogic';
import { nextLifecycleStage } from './QuickAdvance';

const UNDO_MS = 6000;

interface Pending { to: SiteLifecycleStage; enteredAt: string; commit: () => Promise<void> }
/** Pending (not yet saved) one-click advances by site; other stage actions on the same site flush first. */
const pendingBySite = new Map<string, Pending>();
export const flushPendingStage = async (siteId: string): Promise<void> => { await pendingBySite.get(siteId)?.commit(); };

/**
 * One horizontal line of lifecycle stages. With `sites:stage_write`, the NEXT stage is a button: one click shows it done today at once and starts a
 * short undo window ("Hoàn tác" = nothing was sent). When the window ends (or on unmount / another stage action on the site) the existing
 * `POST /sites/:id/stage-transitions` is called once, so history never records a mis-click. Without the permission the line is read-only.
 */
export function StageLine({ siteId, siteName, lifecycleStage, stageDates, isDraft }: { siteId: string; siteName: string; lifecycleStage: SiteLifecycleStage | null | undefined; stageDates?: SiteStageDates | null; isDraft?: boolean }) {
  const mutation = useStageTransition(siteId);
  const { toast } = useToast();
  const canWrite = usePermission(SiteStagePermission.WRITE);
  const [pending, setPending] = useState<{ to: SiteLifecycleStage; enteredAt: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const alive = useRef(true);
  const commitRef = useRef<() => Promise<void>>(async () => {});
  const mutate = useRef(mutation.mutateAsync);
  mutate.current = mutation.mutateAsync;
  useEffect(() => { alive.current = true; return () => { alive.current = false; void commitRef.current(); }; }, []);

  useEffect(() => { if (pending && lifecycleStage === pending.to) setPending(null); }, [pending, lifecycleStage]);

  const shown = pending ? pending.to : lifecycleStage;
  const shownDates: SiteStageDates | null | undefined = pending && stageDates ? { ...stageDates, [pending.to]: { enteredAt: pending.enteredAt, estimated: false } } : stageDates;
  const next = nextLifecycleStage(shown);
  const cells = stageCells(shown, shownDates);
  const interactive = canWrite && !isDraft && !saving;

  function advance() {
    if (!next || pending || saving) return;
    const latest = latestStageEntry(stageDates);
    const day = realToday();
    const enteredAt = latest && day <= latest.day ? latest.iso : dayToIso(day); // never before the latest entry (API rule)
    const entry = { to: next, enteredAt };
    let done = false;
    const commit = async () => {
      if (done) return;
      done = true;
      clearTimeout(timer.current);
      pendingBySite.delete(siteId);
      commitRef.current = async () => {};
      if (alive.current) setSaving(true);
      try {
        await mutate.current({ toStage: entry.to, enteredAt, note: null });
        if (alive.current) toast({ title: `Đã ghi nhận giai đoạn ${SITE_LIFECYCLE_LABELS[entry.to]}`, tone: 'success' });
        return; // success: the effect below clears the optimistic state once the refetched site shows the new stage
      } catch (err) {
        if (alive.current) setPending(null);
        if (alive.current) toast({ title: err instanceof HttpError && err.status === 409 ? 'Công trình đã ở giai đoạn này.' : 'Không lưu được giai đoạn. Đã hoàn lại.', tone: 'error' });
      } finally {
        if (alive.current) setSaving(false);
      }
    };
    commitRef.current = commit;
    pendingBySite.set(siteId, { ...entry, commit });
    setPending(entry);
    toast({ title: `Đã chuyển sang ${SITE_LIFECYCLE_LABELS[next]}`, description: 'Bấm "Hoàn tác" trong vài giây nếu bấm nhầm.', tone: 'info', durationMs: UNDO_MS });
    timer.current = setTimeout(() => void commit(), UNDO_MS);
  }

  function undo() {
    clearTimeout(timer.current);
    pendingBySite.delete(siteId);
    commitRef.current = async () => {};
    setPending(null);
    toast({ title: 'Đã hoàn tác', tone: 'info' });
  }

  return (
    <div className="space-y-2" data-testid="stage-line">
      <ol className="m-0 flex list-none gap-1 p-0" aria-label="Các giai đoạn của công trình" title={`Công trình ${siteName}`}>
        {cells.map((c) => {
          const isNext = interactive && c.stage === next;
          const base = `min-w-0 flex-1 rounded-lg border px-2 py-1.5 text-center ${c.state === 'current' ? 'border-brand-600 bg-brand-50' : c.state === 'done' ? 'border-brand-100 bg-white' : 'border-line bg-white'}`;
          const inner = (
            <>
              <div className={`text-[11px] leading-4 ${c.state === 'todo' ? 'text-muted' : 'font-semibold text-ink'}`}>{c.label}</div>
              <div className="text-[11px] leading-4 text-muted" title={c.estimated ? 'ước tính' : undefined}>{c.at}</div>
            </>
          );
          return (
            <li key={c.stage} data-state={c.state} aria-current={c.state === 'current' ? 'step' : undefined} className="flex min-w-0 flex-1">
              {isNext
                ? <button type="button" disabled={saving} aria-label={`Hoàn thành giai đoạn ${c.label} hôm nay`} onClick={advance}
                    className={`${base} w-full cursor-pointer border-dashed border-brand-600 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 disabled:opacity-60`}>{inner}</button>
                : <div className={`${base} w-full`}>{inner}</div>}
            </li>
          );
        })}
      </ol>
      {pending && !saving && (
        <p className="flex items-center gap-2 text-xs text-muted" role="status">
          Đã chuyển sang {SITE_LIFECYCLE_LABELS[pending.to]}.
          <Button size="sm" variant="secondary" onClick={undo}>Hoàn tác</Button>
        </p>
      )}
    </div>
  );
}
