'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { IntegrationBrand, IntegrationDto, IntegrationInput } from '@dt/shared';
import { api } from './client';

export const useIntegrationBrands = () => useQuery({ queryKey: ['integration-brands'], queryFn: () => api<IntegrationBrand[]>('/integrations/brands') });
export const useIntegrations = () => useQuery({ queryKey: ['integrations'], queryFn: () => api<IntegrationDto[]>('/integrations'), refetchInterval: 10_000 });
export function useIntegrationActions() {
  const qc = useQueryClient();
  const mutate = useMutation({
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
