import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CustomerPermission, SitePermission } from '@dt/shared';
import type { JourneySuggestionsQuery, JourneySuggestionsResponse, CustomerActivityDto, CustomerActivityInput, CustomerJourneyDto, SiteStageHistoryDto, SiteStageTransitionWithActivityInput, BulkStageTransitionInput, UpdateCustomerActivityInput } from '@dt/shared';
import { usePermission } from '@/core';
import { api } from './client';

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

/** Customer story (sites with stage dates + chronological events). */
export const useCustomerJourney = (customerId: string | null) =>
  useQuery({ queryKey: ['journey', customerId], enabled: !!customerId, queryFn: () => api<CustomerJourneyDto>(`/customers/${customerId}/journey`) });

/** Lifecycle suggestions/reminders (needs customers:read + sites:read; does not fire without them). Key lives under `journey`, so stage/activity mutations refresh it. */
export const useJourneySuggestions = (q: JourneySuggestionsQuery = {}) => {
  const allowed = usePermission([CustomerPermission.READ, SitePermission.READ], 'all');
  const qs = new URLSearchParams();
  if (q.customerId) qs.set('customerId', q.customerId);
  if (q.siteId) qs.set('siteId', q.siteId);
  if (q.limit) qs.set('limit', String(q.limit));
  const query = qs.toString();
  return useQuery({ queryKey: ['journey', 'suggestions', q.customerId ?? null, q.siteId ?? null, q.limit ?? null], enabled: allowed, queryFn: () => api<JourneySuggestionsResponse>(`/journey/suggestions${query ? `?${query}` : ''}`) });
};

const useInvalidateJourney = () => {
  const qc = useQueryClient();
  return () => { void qc.invalidateQueries({ queryKey: ['journey'] }); };
};

export const useCreateActivity = (customerId: string) => {
  const done = useInvalidateJourney();
  return useMutation({ mutationFn: (v: CustomerActivityInput) => api<CustomerActivityDto>(`/customers/${customerId}/activities`, json('POST', v)), onSuccess: done });
};
export const useUpdateActivity = (customerId: string) => {
  const done = useInvalidateJourney();
  return useMutation({
    mutationFn: ({ id, ...v }: { id: string } & UpdateCustomerActivityInput) => api<CustomerActivityDto>(`/customers/${customerId}/activities/${id}`, json('PATCH', v)),
    onSuccess: done,
  });
};
export const useDeleteActivity = (customerId: string) => {
  const done = useInvalidateJourney();
  return useMutation({ mutationFn: (id: string) => api<void>(`/customers/${customerId}/activities/${id}`, { method: 'DELETE' }), onSuccess: done });
};

/** Stage change: refreshes site detail (hub stepper), stage history, the journey and site lists. */
export const useStageTransition = (siteId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: SiteStageTransitionWithActivityInput) => api<SiteStageHistoryDto>(`/sites/${siteId}/stage-transitions`, json('POST', v)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['sites'] });
      void qc.invalidateQueries({ queryKey: ['journey'] });
      void qc.invalidateQueries({ queryKey: ['customers'] });
    },
  });
};

/** Bulk stage change for several sites of one customer (all-or-nothing). Refreshes journey, sites and customers. */
export const useBulkStageTransition = (customerId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: BulkStageTransitionInput) => api<unknown>(`/customers/${customerId}/stage-transitions`, json('POST', v)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['sites'] });
      void qc.invalidateQueries({ queryKey: ['journey'] });
      void qc.invalidateQueries({ queryKey: ['customers'] });
    },
  });
};
