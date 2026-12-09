/**
 * Data-hook pattern (see docs/ui-core.md "Data pattern"):
 * - Every request goes through `api<T>()` (client.ts): in-memory access token, single-flight refresh, `HttpError`.
 * - One hook per resource: `useX()` = useQuery with a stable key `['x', filters]`; lists use `placeholderData: keepPreviousData`.
 * - Mutations invalidate the affected keys in `onSuccess`. Pages/components never call `fetch`/`api` directly.
 * - Core components take `data/loading/error/onRetry` props, wired from `query.data/isPending/error/refetch`.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CustomerDto, CustomerInput, CustomerListResponse, CustomerStatus, CustomerType, DashboardData, RootCauseAnalysis } from '@dt/shared';
import { api } from './client';

export const useDashboard = () => useQuery({ queryKey: ['dashboard'], queryFn: () => api<DashboardData>('/dashboard') });
export const useAnalysis = () =>
  useMutation({ mutationFn: (alertId: string) => api<RootCauseAnalysis>(`/alerts/${alertId}/analysis`, { method: 'POST' }) });

export interface CustomerFilters { q?: string; status?: CustomerStatus | ''; type?: CustomerType | ''; page: number; pageSize: number }
export const useCustomers = (f: CustomerFilters) =>
  useQuery({
    queryKey: ['customers', f],
    placeholderData: keepPreviousData,
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(f.page), pageSize: String(f.pageSize) });
      if (f.q) qs.set('q', f.q);
      if (f.status) qs.set('status', f.status);
      if (f.type) qs.set('type', f.type);
      return api<CustomerListResponse>(`/customers?${qs}`);
    },
  });

function useCustomerMutation<V>(fn: (v: V) => Promise<CustomerDto | void>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['customers'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}
const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });
export const useCreateCustomer = () => useCustomerMutation((v: CustomerInput) => api<CustomerDto>('/customers', json('POST', v)));
export const useUpdateCustomer = () =>
  useCustomerMutation((v: { id: string; input: Partial<CustomerInput> }) => api<CustomerDto>(`/customers/${v.id}`, json('PATCH', v.input)));
export const useDeleteCustomer = () => useCustomerMutation((id: string) => api<void>(`/customers/${id}`, { method: 'DELETE' }));
