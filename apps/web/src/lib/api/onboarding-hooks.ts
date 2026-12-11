// TanStack Query hooks for the onboarding endpoints (GET/PATCH /onboarding, POST /onboarding/events). Re-exported from hooks.ts.
import { useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { OnboardingDto, OnboardingEvent, UpdateOnboardingRequest } from '@dt/shared';
import { api } from './client';

export const ONBOARDING_KEY = ['onboarding'] as const;

/** Refetched on window focus and (by the host) on route change and after other mutations; 15 s stale time. */
export const useOnboarding = (enabled = true) =>
  useQuery({ queryKey: ONBOARDING_KEY, enabled, staleTime: 15_000, refetchOnWindowFocus: true, queryFn: () => api<OnboardingDto>('/onboarding') });

export function useUpdateOnboarding() {
  const qc = useQueryClient();
  return useMutation({
    mutationKey: ['onboarding', 'update'],
    mutationFn: (v: UpdateOnboardingRequest) => api<OnboardingDto>('/onboarding', { method: 'PATCH', body: JSON.stringify(v) }),
    // a GET still in flight must not overwrite the fresher PATCH result
    onMutate: () => qc.cancelQueries({ queryKey: ONBOARDING_KEY }),
    onSuccess: (dto) => { qc.setQueryData(ONBOARDING_KEY, dto); },
  });
}

/** Fire-and-forget event; errors are ignored. */
export function useOnboardingEvent() {
  const qc = useQueryClient();
  return (event: OnboardingEvent) => {
    api<void>('/onboarding/events', { method: 'POST', body: JSON.stringify({ event }) })
      .then(() => qc.invalidateQueries({ queryKey: ONBOARDING_KEY }))
      .catch(() => undefined);
  };
}

/** Posts `monitoring_viewed` once per mount (server side is idempotent). */
export function useReportMonitoringViewed() {
  const send = useOnboardingEvent();
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    send('monitoring_viewed');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
