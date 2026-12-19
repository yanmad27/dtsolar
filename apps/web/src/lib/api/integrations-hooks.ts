'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { IntegrationBrand, IntegrationDto, IntegrationInput } from '@dt/shared';
import { api } from './client';

export const useIntegrationBrands = () => useQuery({ queryKey: ['integration-brands'], queryFn: () => api<IntegrationBrand[]>('/integrations/brands') });
export const useIntegrations = () => useQuery({ queryKey: ['integrations'], queryFn: () => api<IntegrationDto[]>('/integrations'), refetchInterval: 10_000 });
/** The one connection of a site (unique per org+site), or null. Filters the org list client-side; no extra API route. */
export function useSiteIntegration(siteId: string) {
  // Same cache entry as the org list; polls only while this site has a connection (status changes), not on every project page.
  const q = useQuery({ queryKey: ['integrations'], queryFn: () => api<IntegrationDto[]>('/integrations'), refetchInterval: (query) => (query.state.data?.some((c) => c.siteId === siteId) ? 10_000 : false) });
  return { ...q, connection: q.data?.find((c) => c.siteId === siteId) ?? null };
}
export function useIntegrationActions() {
  const qc = useQueryClient();
  const mutate = useMutation({
    gcTime: 0, // variables carry plaintext credentials: never keep them in the MutationCache
    mutationFn: (v: { action: 'create'; input: IntegrationInput } | { action: 'sync' | 'enabled' | 'credentials' | 'config'; id: string; body?: unknown }) => {
      if (v.action === 'create') return api('/integrations', { method: 'POST', body: JSON.stringify(v.input) });
      const suffix = v.action === 'enabled' ? '' : `/${v.action}`;
      return api(`/integrations/${v.id}${suffix}`, { method: v.action === 'sync' ? 'POST' : 'PATCH', ...(v.body === undefined ? {} : { body: JSON.stringify(v.body) }) });
    },
    onSuccess: () => {
      for (const key of ['integrations', 'sites', 'monitoring', 'dashboard']) void qc.invalidateQueries({ queryKey: [key] });
    },
  });
  return mutate;
}
