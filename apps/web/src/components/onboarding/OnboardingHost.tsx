'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { TOUR_STEPS, type TourStatus } from '@dt/shared';
import { useAuth } from '@/lib/api/auth';
import { ONBOARDING_KEY, useOnboarding, useUpdateOnboarding } from '@/lib/api/onboarding-hooks';
import { Tour } from './Tour';
import { Checklist } from './Checklist';

export const OPEN_EVENT = 'dt:onboarding:open';

/** Guided tour + "Bắt đầu nhanh" checklist. Mounted once in Shell. State is persisted through PATCH /onboarding. */
export function OnboardingHost() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const pathname = usePathname();
  const q = useOnboarding(!!user);
  const update = useUpdateOnboarding();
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

  // refetch after route changes and after any successful mutation elsewhere (customer/site/ticket creation...)
  useEffect(() => { if (user) void qc.invalidateQueries({ queryKey: ONBOARDING_KEY }); }, [pathname, user, qc]);
  useEffect(() => qc.getMutationCache().subscribe((e) => {
    if (e.type === 'updated' && e.action.type === 'success' && e.mutation.options.mutationKey?.[0] !== 'onboarding') void qc.invalidateQueries({ queryKey: ONBOARDING_KEY });
  }), [qc]);

  // other UI (support widget menu "Hướng dẫn bắt đầu") can open the checklist
  useEffect(() => {
    const open = () => setPanel(true);
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, []);

  const save = (status: TourStatus, step?: number) => update.mutate({ tour: step === undefined ? { status } : { status, step } });
  const onStep = (step: number) => { setTour({ open: true, step }); save('in_progress', step); };
  const close = (status: TourStatus) => { setTour({ open: false, step: 0 }); save(status); };
  const replay = () => { update.mutate({ reset: true, checklistDismissed: false }, { onSuccess: () => setTour({ open: true, step: 0 }) }); };

  if (!user || !data) return null;
  const { checklist } = data;
  return (
    <>
      {tour.open && <Tour step={tour.step} onStep={onStep} onSkip={() => close('skipped')} onFinish={() => close('completed')} />}
      {(!checklist.dismissed || panel) && checklist.items.length > 0 && !tour.open && (
        <Checklist
          data={checklist} open={panel} onOpenChange={setPanel}
          onDismiss={() => { setPanel(false); update.mutate({ checklistDismissed: true }); }}
          onReplayTour={() => { setPanel(false); replay(); }}
        />
      )}
    </>
  );
}
