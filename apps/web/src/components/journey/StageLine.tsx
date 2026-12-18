'use client';
import { useEffect, useRef, useState } from 'react';
import { SITE_LIFECYCLE_LABELS, SITE_LIFECYCLE_STAGES, SiteStagePermission, type SiteLifecycleStage, type SiteStageDates } from '@dt/shared';
import { Button, usePermission, useToast } from '@/core';
import { HttpError } from '@/lib/api/client';
import { useStageTransition } from '@/lib/api/hooks';
import { dayToIso, latestStageEntry, nextLifecycleStage, realToday, stageCells } from './journeyLogic';
import { registerPendingStage, unregisterPendingStage } from './pendingStage';

const UNDO_MS = 6000;
const SAVED_HOLD_MS = 4000; // keep the optimistic view this long after a save, until the refetched site shows the stage
const EMPTY_DATES = Object.fromEntries(SITE_LIFECYCLE_STAGES.map((s) => [s, null])) as SiteStageDates;

type Phase = 'window' | 'saving' | 'saved';

/**
 * One horizontal line of lifecycle stages. With `sites:stage_write`, the NEXT stage is a button: one click shows it done today at once and starts a
 * short undo window ("Hoàn tác" = nothing was sent). When the window ends (or on unmount / another stage action on the site, via `flushPendingStage`)
 * the existing `POST /sites/:id/stage-transitions` is called once, so history never records a mis-click. Without the permission the line is read-only.
 * `fallbackAt` = display dates for cells with no history date (e.g. commissioning date).
 */
export function StageLine({ siteId, siteName, lifecycleStage, stageDates, isDraft, fallbackAt }: { siteId: string; siteName: string; lifecycleStage: SiteLifecycleStage | null | undefined; stageDates?: SiteStageDates | null; isDraft?: boolean; fallbackAt?: Partial<Record<SiteLifecycleStage, string | null>> }) {
  const mutation = useStageTransition(siteId);
  const { toast } = useToast();
  const canWrite = usePermission(SiteStagePermission.WRITE);
  const [pending, setPending] = useState<{ to: SiteLifecycleStage; enteredAt: string } | null>(null);
  const [phase, setPhase] = useState<Phase>('window');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const holdTimer = useRef<ReturnType<typeof setTimeout>>(undefined); // 'saved' hold, separate so a new advance can cancel it
  const alive = useRef(true);
  const runRef = useRef<(() => Promise<boolean>) | null>(null);
  const regRef = useRef<{ to: SiteLifecycleStage; enteredAt: string; run: () => Promise<boolean> } | null>(null);
  const mutate = useRef(mutation.mutateAsync);
  mutate.current = mutation.mutateAsync;
  const toastRef = useRef(toast);
  toastRef.current = toast;
  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimeout(timer.current); clearTimeout(holdTimer.current); void runRef.current?.(); }; }, []);

  useEffect(() => { if (pending && phase === 'saved' && lifecycleStage === pending.to) { clearTimeout(holdTimer.current); setPending(null); } }, [pending, phase, lifecycleStage]);
  useEffect(() => { // closing/reloading the tab inside the undo window would drop the change: ask the browser to confirm
    if (!pending || phase !== 'window') return;
    const guard = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [pending, phase]);

  const shown = pending ? pending.to : lifecycleStage;
  const shownDates: SiteStageDates | null | undefined = pending ? { ...(stageDates ?? EMPTY_DATES), [pending.to]: { enteredAt: pending.enteredAt, estimated: false } } : stageDates;
  const next = nextLifecycleStage(shown);
  const cells = stageCells(shown, shownDates).map((c) => (c.at === '—' && c.state !== 'todo' && fallbackAt?.[c.stage] ? { ...c, at: fallbackAt[c.stage] as string } : c));
  const interactive = canWrite && !isDraft && !pending;

  function advance() {
    if (!next || pending) return;
    const latest = latestStageEntry(stageDates);
    const day = realToday();
    const enteredAt = latest && day <= latest.day ? latest.iso : dayToIso(day); // never before the latest entry (API rule)
    const entry = { to: next, enteredAt };
    clearTimeout(holdTimer.current);
    let started: Promise<boolean> | null = null;
    const run = () => started ??= (async () => {
      clearTimeout(timer.current);
      runRef.current = null;
      if (alive.current) setPhase('saving');
      try {
        await mutate.current({ toStage: entry.to, enteredAt, note: null });
        toastRef.current({ title: `Đã ghi nhận giai đoạn ${SITE_LIFECYCLE_LABELS[entry.to]}`, tone: 'success' });
        if (alive.current) { setPhase('saved'); holdTimer.current = setTimeout(() => { if (alive.current) setPending(null); }, SAVED_HOLD_MS); }
        return true;
      } catch (err) {
        toastRef.current({ title: err instanceof HttpError && err.status === 409 ? 'Công trình đã ở giai đoạn này.' : 'Không lưu được giai đoạn. Đã hoàn lại.', tone: 'error' });
        if (alive.current) setPending(null); // roll back
        return false;
      } finally {
        unregisterPendingStage(siteId, reg);
      }
    })();
    const reg = { ...entry, run };
    runRef.current = run;
    regRef.current = reg;
    registerPendingStage(siteId, reg);
    setPhase('window');
    setPending(entry);
    toast({ title: `Đã chuyển sang ${SITE_LIFECYCLE_LABELS[next]}`, description: 'Bấm "Hoàn tác" trong vài giây nếu bấm nhầm.', tone: 'info', durationMs: UNDO_MS });
    timer.current = setTimeout(() => void run(), UNDO_MS);
  }

  function undo() {
    clearTimeout(timer.current);
    if (regRef.current) unregisterPendingStage(siteId, regRef.current);
    runRef.current = null;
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
                ? <button type="button" aria-label={`Hoàn thành giai đoạn ${c.label} hôm nay`} onClick={advance}
                    className={`${base} w-full cursor-pointer border-dashed border-brand-600 hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 disabled:opacity-60`}>{inner}</button>
                : <div className={`${base} w-full`}>{inner}</div>}
            </li>
          );
        })}
      </ol>
      {pending && phase === 'window' && (
        <p className="flex items-center gap-2 text-xs text-muted" role="status">
          Đã chuyển sang {SITE_LIFECYCLE_LABELS[pending.to]}.
          <Button size="sm" variant="secondary" onClick={undo}>Hoàn tác</Button>
        </p>
      )}
    </div>
  );
}
