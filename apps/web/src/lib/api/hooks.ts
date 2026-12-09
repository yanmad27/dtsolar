/**
 * Data-hook pattern (see docs/ui-core.md "Data pattern"):
 * - Every request goes through `api<T>()` (client.ts): in-memory access token, single-flight refresh, `HttpError`.
 * - One hook per resource: `useX()` = useQuery with a stable key `['x', filters]`; lists use `placeholderData: keepPreviousData`.
 * - Mutations invalidate the affected keys in `onSuccess`. Pages/components never call `fetch`/`api` directly.
 * - Core components take `data/loading/error/onRetry` props, wired from `query.data/isPending/error/refetch`.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CustomerDto, CustomerInput, CustomerListResponse, CustomerStatus, CustomerType, DashboardData, RootCauseAnalysis } from '@dt/shared';
import type {
  ConnectorInfo, ConnectorTestResult, ConnectorVendor, SiteDetailDto, SiteInput, SiteLifecycleStage, SiteListResponse, SiteStatus,
} from '@dt/shared';
import type { MonitoringRange, SimulateTelemetryResult, SiteMonitoringDto } from '@dt/shared';
import { api, HttpError } from './client';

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

export interface SiteFilters {
  q?: string; status?: SiteStatus | ''; lifecycleStage?: SiteLifecycleStage | ''; connectorVendor?: ConnectorVendor | ''; customerId?: string;
  page: number; pageSize: number;
}
export const useSites = (f: SiteFilters) =>
  useQuery({
    queryKey: ['sites', f],
    placeholderData: keepPreviousData,
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(f.page), pageSize: String(f.pageSize) });
      if (f.q) qs.set('q', f.q);
      if (f.status) qs.set('status', f.status);
      if (f.lifecycleStage) qs.set('lifecycleStage', f.lifecycleStage);
      if (f.connectorVendor) qs.set('connectorVendor', f.connectorVendor);
      if (f.customerId) qs.set('customerId', f.customerId);
      return api<SiteListResponse>(`/sites?${qs}`);
    },
  });

export const useConnectors = () => useQuery({ queryKey: ['connectors'], staleTime: 5 * 60_000, queryFn: () => api<ConnectorInfo[]>('/connectors') });
export const useTestConnector = () =>
  useMutation({ mutationFn: (v: { vendor: ConnectorVendor; config: Record<string, string | number | boolean> }) => api<ConnectorTestResult>('/connectors/test', json('POST', v)) });

export const useCreateSite = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: SiteInput) => api<SiteDetailDto>('/sites', json('POST', v)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['sites'] });
      void qc.invalidateQueries({ queryKey: ['customers'] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
};

export const useSiteMonitoring = (siteId: string, range: MonitoringRange, date: string) =>
  useQuery({
    queryKey: ['monitoring', siteId, range, date],
    retry: (n, e) => !(e instanceof HttpError && e.status === 404) && n < 2,
    // While a scenario is being regenerated the values are incomplete: refetch until it settles.
    // A brand-new site has devices but no samples until the worker finishes: poll briefly (≈30 s) instead of forever.
    refetchInterval: (q) => {
      const d = q.state.data;
      if (d?.generating) return 3000;
      return d && !d.hasData && d.inverters.length > 0 && q.state.dataUpdateCount < 10 ? 3000 : false;
    },
    queryFn: () => {
      const qs = new URLSearchParams({ range });
      if (date) qs.set('date', date);
      return api<SiteMonitoringDto>(`/sites/${siteId}/monitoring?${qs}`);
    },
  });

export const useSimulateTelemetry = (siteId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<SimulateTelemetryResult>(`/sites/${siteId}/telemetry/simulate`, json('POST', { profile: 'output_drop' })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['monitoring', siteId] });
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
};
