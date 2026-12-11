'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { TOUR_STEPS, type TourStatus, type UpdateOnboardingRequest } from '@dt/shared';
import { useToast } from '@/core';
import { useAuth } from '@/lib/api/auth';
import { ONBOARDING_KEY, useOnboarding, useUpdateOnboarding } from '@/lib/api/onboarding-hooks';
import { Tour } from './Tour';
import { Checklist } from './Checklist';

export const OPEN_EVENT = 'dt:onboarding:open';
/** Query roots whose invalidation can change a checklist tick. */
const RELEVANT = new Set(['customers', 'sites', 'tickets', 'alert-analyses']);

/** Guided tour + "Bắt đầu nhanh" checklist. Mounted once in Shell. State is persisted through PATCH /onboarding. */
export function OnboardingHost() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const pathname = usePathname();
  const q = useOnboarding(!!user);
  const update = useUpdateOnboarding();
  const { toast } = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const data = q.data;
  const [tour, setTour] = useState<{ open: boolean; step: number }>({ open: false, step: 0 });
  const [panel, setPanel] = useState(false);
  const autoStarted = useRef(false);

  // auto-start once per mount, never for demo-org users (server sets shouldAutoStart=false)
  useEffect(() => {
    if (!data || autoStarted.current || !data.tour.shouldAutoStart) return;
    autoStarted.current = true;
    setTour({ open: true, step: Math.min(data.tour.step, TOUR_STEPS.length - 1) });
  }, [data]);

  // refetch after route changes only when stale (staleTime 15 s) ...
  useEffect(() => { if (user) void qc.refetchQueries({ queryKey: ONBOARDING_KEY, stale: true }); }, [pathname, user, qc]);
  // ... and, debounced, when a query that feeds the checklist is invalidated (customer/site/ticket creation, analysis)
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = qc.getQueryCache().subscribe((e) => {
      if (e.type !== 'updated' || e.action.type !== 'invalidate' || !RELEVANT.has(String(e.query.queryKey[0]))) return;
      clearTimeout(t);
      t = setTimeout(() => { void qc.invalidateQueries({ queryKey: ONBOARDING_KEY }); }, 500);
    });
    return () => { off(); clearTimeout(t); };
  }, [qc]);

  // other UI (support widget "Hướng dẫn bắt đầu") re-opens the checklist; a dismissed guide is un-dismissed on the server first
  const dismissedRef = useRef(false);
  dismissedRef.current = !!data?.checklist.dismissed;
  const mutateRef = useRef(update.mutate);
  mutateRef.current = update.mutate;
  useEffect(() => {
    const open = () => {
      if (!dismissedRef.current) { setPanel(true); return; }
      mutateRef.current({ checklistDismissed: false }, { onSuccess: () => setPanel(true), onError: () => toastRef.current({ title: 'Không lưu được tiến trình hướng dẫn. Vui lòng thử lại.', tone: 'error' }) });
    };
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, []);

  // local state changes only after the server confirmed; failures keep the current state and show a toast
  const fail = () => toast({ title: 'Không lưu được tiến trình hướng dẫn. Vui lòng thử lại.', tone: 'error' });
  const save = (body: UpdateOnboardingRequest, onSuccess: () => void) => update.mutate(body, { onSuccess, onError: fail });
  const onStep = (step: number) => save({ tour: { status: 'in_progress', step } }, () => setTour({ open: true, step }));
  const close = (status: TourStatus) => save({ tour: { status } }, () => setTour({ open: false, step: 0 }));
  const replay = () => save({ reset: true, checklistDismissed: false }, () => { setPanel(false); setTour({ open: true, step: 0 }); });

  if (!user || !data) return null; // also hides everything when GET /onboarding failed
  const { checklist } = data;
  return (
    <>
      {tour.open && <Tour busy={update.isPending} step={tour.step} onStep={onStep} onSkip={() => close('skipped')} onFinish={() => close('completed')} />}
      {(!checklist.dismissed || panel) && checklist.items.length > 0 && !tour.open && (
        <Checklist
          data={checklist} open={panel} onOpenChange={setPanel}
          pending={update.isPending}
          onDismiss={() => save({ checklistDismissed: true }, () => setPanel(false))}
          onReplayTour={replay}
        />
      )}
    </>
  );
}
