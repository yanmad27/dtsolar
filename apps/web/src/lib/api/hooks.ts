/**
 * Data-hook pattern (see docs/ui-core.md "Data pattern"):
 * - Every request goes through `api<T>()` (client.ts): in-memory access token, single-flight refresh, `HttpError`.
 * - One hook per resource: `useX()` = useQuery with a stable key `['x', filters]`; lists use `placeholderData: keepPreviousData`.
 * - Mutations invalidate the affected keys in `onSuccess`. Pages/components never call `fetch`/`api` directly.
 * - Core components take `data/loading/error/onRetry` props, wired from `query.data/isPending/error/refetch`.
 */
import { useEffect, useRef, useState } from 'react';
import { traceIdOf } from './errors';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeDto } from '@dt/shared';
import type { CustomerDetailDto, CustomerDto, CustomerInput, CustomerListResponse, CustomerStatus, CustomerType, DashboardData, RootCauseAnalysis } from '@dt/shared';
import type {
  ConnectorInfo, ConnectorTestResult, ConnectorVendor, SiteDetailDto, SiteDraftInput, SiteInput, SiteLifecycleStage, SiteListResponse, SiteStatus,
} from '@dt/shared';
import type { DemoScenarioResetResult, MonitoringRange, SimulateTelemetryResult, SiteMonitoringDto } from '@dt/shared';
import type {
  AlertAnalysisDto, AlertDto, AlertListResponse, AlertStatus, AlertType, DetectResult, Severity, UpdateAlertInput,
} from '@dt/shared';
import type { ListResponse, SiteDaySummaryDto, SiteDeviceDto, SiteEventDto, SiteEventsSummary } from '@dt/shared';
import { SEARCH_MIN_LENGTH } from '@dt/shared';
import type { AlertSeenResponse, NotificationsResponse, SearchResponse } from '@dt/shared';
import type { ChangeTicketStatusInput, ChecklistItem, CreateTechnicianInput, CreateTechnicianResponse, CreateTicketInput, TechnicianDto, UpdateTicketInput, TicketDetailDto, TicketDto, TicketListResponse, TicketStatus } from '@dt/shared';
import type { ImpactMetrics } from '@dt/shared';
import { api, HttpError } from './client';

/** `range` = `toApiRange()` of the selected window (`from` inclusive, `to` exclusive); none = the API's default 7 VN days. */
export const useDashboard = (range?: { from: string; to: string }) =>
  useQuery({
    queryKey: ['dashboard', range?.from ?? null, range?.to ?? null],
    placeholderData: keepPreviousData,
    queryFn: () => api<DashboardData>(range ? `/dashboard?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}` : '/dashboard'),
  });
export const useAnalysis = () =>
  useMutation({ mutationFn: (alertId: string) => api<RootCauseAnalysis>(`/alerts/${alertId}/analysis`, { method: 'POST' }) });

export interface CustomerFilters {
  q?: string; status?: CustomerStatus | ''; type?: CustomerType | ''; province?: string;
  /** `name|siteCount|capacity:asc|desc` (API default: newest first). */
  sort?: string;
  /** KPI window (ISO instants, `from` inclusive, `to` exclusive); omit for the API default 7 VN days. */
  from?: string; to?: string;
  /** List the soft-deleted customers instead (`customers:write` only). */
  deleted?: boolean;
  page: number; pageSize: number;
  /** Hold the request (e.g. until the org clock is known). */
  enabled?: boolean;
}
export const useCustomers = (f: CustomerFilters) =>
  useQuery({
    queryKey: ['customers', 'list', f],
    placeholderData: keepPreviousData,
    enabled: f.enabled ?? true,
    queryFn: () => {
      const qs = new URLSearchParams({ page: String(f.page), pageSize: String(f.pageSize) });
      for (const k of ['q', 'status', 'type', 'province', 'sort', 'from', 'to'] as const) if (f[k]) qs.set(k, f[k]);
      if (f.deleted) qs.set('deleted', 'true');
      return api<CustomerListResponse>(`/customers?${qs}`);
    },
  });
export const useCustomer = (id: string | null) =>
  useQuery({ queryKey: ['customers', 'detail', id], enabled: !!id, queryFn: () => api<CustomerDetailDto>(`/customers/${id}`) });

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
export const useRestoreCustomer = () => useCustomerMutation((id: string) => api<CustomerDto>(`/customers/${id}/restore`, { method: 'POST' }));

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

/** Every site (all pages, name+id only) for pickers that must reach each site, not just the first page. */
export const useAllSites = () =>
  useQuery({
    queryKey: ['sites', 'all'],
    queryFn: async () => {
      const pageSize = 100;
      const items: SiteListResponse['items'] = [];
      for (let page = 1; ; page++) {
        const r = await api<SiteListResponse>(`/sites?page=${page}&pageSize=${pageSize}`);
        items.push(...r.items);
        if (r.items.length < pageSize || items.length >= r.total) return items;
      }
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

const invalidateSites = (qc: ReturnType<typeof useQueryClient>, siteId?: string) => {
  if (siteId) void qc.invalidateQueries({ queryKey: ['monitoring', siteId] });
  void qc.invalidateQueries({ queryKey: ['sites'] });
  void qc.invalidateQueries({ queryKey: ['customers'] });
  void qc.invalidateQueries({ queryKey: ['dashboard'] });
};

/** "Lưu nháp": creates a site with `status: 'ban_nhap'` (only customerId + name required). */
export const useSaveSiteDraft = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: SiteDraftInput) => api<SiteDetailDto>('/sites', json('POST', { ...v, status: 'ban_nhap' satisfies SiteStatus })),
    onSuccess: () => invalidateSites(qc),
  });
};

/** Edits a site (a draft stays a draft; status cannot change here). */
export const useUpdateSite = (id: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: Partial<Omit<SiteInput, 'status' | 'devices' | 'simulationProfile'>>) => api<SiteDetailDto>(`/sites/${id}`, json('PATCH', v)),
    onSuccess: () => invalidateSites(qc, id),
  });
};

/** Draft → active; 400 lists the missing required fields. */
export const usePublishSite = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<SiteDetailDto>(`/sites/${id}/publish`, { method: 'POST' }),
    onSuccess: (_d, id) => invalidateSites(qc, id),
  });
};

export const POLL_MS = 3000;
export const EMPTY_WINDOW_MS = 30_000;
const isTerminal = (e: unknown) => e instanceof HttpError && (e.status === 404 || e.status === 403);

/**
 * Polling policy for site monitoring (pure; unit-tested).
 * - a terminal error (404/403) stops polling even when a cached `generating: true` is still present;
 * - `generating` keeps polling; a new site with inverters but no samples polls for at most EMPTY_WINDOW_MS since its first empty response.
 */
export function monitoringPoll(data: SiteMonitoringDto | undefined, error: unknown, firstEmptyAt: number | undefined, now: number): { interval: number | false; firstEmptyAt: number | undefined } {
  if (isTerminal(error)) return { interval: false, firstEmptyAt };
  if (data?.generating) return { interval: POLL_MS, firstEmptyAt: undefined };
  if (data && !data.hasData && data.inverters.length > 0) {
    const first = firstEmptyAt ?? now;
    return { interval: now - first < EMPTY_WINDOW_MS ? POLL_MS : false, firstEmptyAt: first };
  }
  return { interval: false, firstEmptyAt: undefined };
}

export const useSiteMonitoring = (siteId: string, range: MonitoringRange, date: string) => {
  const firstEmpty = useRef<Map<string, number>>(new Map());
  return useQuery({
    queryKey: ['monitoring', siteId, range, date],
    retry: (n, e) => !isTerminal(e) && n < 2,
    refetchInterval: (q) => {
      if (q.state.data?.source) return 30_000;
      const key = q.queryHash;
      const r = monitoringPoll(q.state.data, q.state.error, firstEmpty.current.get(key), Date.now());
      if (r.firstEmptyAt === undefined) firstEmpty.current.delete(key);
      else firstEmpty.current.set(key, r.firstEmptyAt);
      return r.interval;
    },
    queryFn: () => {
      const qs = new URLSearchParams({ range });
      if (date) qs.set('date', date);
      return api<SiteMonitoringDto>(`/sites/${siteId}/monitoring?${qs}`);
    },
  });
};

/** Reopens the seeded demo alert after a completed run (per-scenario reset); refreshes everything that shows alerts/tickets. */
export const useResetDemoScenario = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<DemoScenarioResetResult>('/demo/scenario/reset', json('POST', {})),
    onSuccess: () => {
      for (const k of ['alerts', 'alert', 'alert-analyses', 'notifications', 'dashboard', 'tickets', 'ticket', 'ticket-summary', 'reports']) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
};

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

export interface AlertFilters { siteId?: string; type?: AlertType | ''; severity?: Severity | ''; status?: AlertStatus | ''; from?: string; to?: string; sort?: 'detectedAt' | 'dropPercent'; order?: 'asc' | 'desc'; page: number; pageSize: number }
/** Query string of GET /alerts: empty filters are omitted (pure; unit-tested). */
export function alertQuery(f: AlertFilters): string {
  const qs = new URLSearchParams({ page: String(f.page), pageSize: String(f.pageSize) });
  for (const k of ['siteId', 'type', 'severity', 'status', 'from', 'to', 'sort', 'order'] as const) if (f[k]) qs.set(k, f[k]);
  return qs.toString();
}
export const useAlerts = (f: AlertFilters, enabled = true) =>
  useQuery({ queryKey: ['alerts', f], enabled, placeholderData: keepPreviousData, queryFn: () => api<AlertListResponse>(`/alerts?${alertQuery(f)}`) });
/** Single alert by decimal id (deep link `?alert=`); 404/403 are terminal (no retry). */
export const useAlert = (id: string) =>
  useQuery({ queryKey: ['alert', id], enabled: id !== '', retry: (n, e) => !isTerminal(e) && n < 2, queryFn: () => api<AlertDto>(`/alerts/${id}`) });
export const useAlertAnalyses = (alertId: string) =>
  useQuery({ queryKey: ['alert-analyses', alertId], enabled: alertId !== '', queryFn: () => api<ListResponse<AlertAnalysisDto>>(`/alerts/${alertId}/analyses?pageSize=100`) });

function useAlertInvalidate() {
  const qc = useQueryClient();
  return () => {
    for (const k of ['alerts', 'alert', 'alert-analyses', 'dashboard']) void qc.invalidateQueries({ queryKey: [k] });
  };
}
/** POST /alerts/:id/analysis: same inputs return the latest version unchanged (compare `id` with the previous latest). */
export const useRunAlertAnalysis = () => {
  const done = useAlertInvalidate();
  return useMutation({ mutationFn: (alertId: string) => api<AlertAnalysisDto>(`/alerts/${alertId}/analysis`, { method: 'POST' }), onSuccess: done });
};
export const useDetectSite = () => {
  const done = useAlertInvalidate();
  return useMutation({ mutationFn: (siteId: string) => api<DetectResult>(`/sites/${siteId}/detect`, { method: 'POST' }), onSuccess: done });
};
export const useMarkAlertSeen = () => {
  const done = useAlertInvalidate();
  const qc = useQueryClient();
  return useMutation({
    // The bell counts per-user seen state (POST /alerts/:id/seen), separate from the alert's own seenAt: record both so the badge follows.
    mutationFn: async (v: { id: string } & UpdateAlertInput) => {
      const alert = await api<AlertDto>(`/alerts/${v.id}`, json('PATCH', { seen: v.seen }));
      if (v.seen) await api<AlertSeenResponse>(`/alerts/${v.id}/seen`, { method: 'POST' }).catch(() => undefined);
      return alert;
    },
    onSuccess: done,
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['notifications'] }); },
  });
};

/**
 * The organization's "now" from `GET /auth/me` (`orgNow`): the fixed demo instant when the org has `demo_now`, else server
 * real time. Screens use this (with the helpers in `core/date`) instead of `new Date()`. There is NO device-clock fallback:
 * `now` is null until `/auth/me` loads (`ready` = false), so consumers MUST gate on `ready` (skeleton, or disable the query).
 * Real-time orgs refetch each minute.
 */
export function useOrgNow(): { now: Date | null; ready: boolean; error: boolean; traceId?: string; refetch: () => void } {
  const q = useQuery({ queryKey: ['me'], queryFn: () => api<MeDto>('/auth/me'), staleTime: 60_000, refetchInterval: 60_000 });
  const org = q.data?.orgNow ? new Date(q.data.orgNow) : null;
  return { now: org, ready: !!org, error: q.isError && !org, traceId: traceIdOf(q.error), refetch: () => void q.refetch() };
}

/** Design-06 day view (F7): selected VN day with the previous-day comparison. `date` '' = the org's today. Keeps the previous day while the next loads. */
export const useSiteDaySummary = (siteId: string, date: string) =>
  useQuery({
    queryKey: ['monitoring', siteId, 'summary', date],
    refetchInterval: (q) => q.state.data?.source ? 30_000 : false,
    placeholderData: keepPreviousData,
    retry: (n, e) => !isTerminal(e) && n < 2,
    queryFn: () => api<SiteDaySummaryDto>(`/sites/${siteId}/monitoring/summary${date ? `?date=${date}` : ''}`),
  });
export const useSiteDetail = (siteId: string, enabled = true) =>
  useQuery({ queryKey: ['sites', 'detail', siteId], enabled: enabled && !!siteId, retry: (n, e) => !isTerminal(e) && n < 2, queryFn: () => api<SiteDetailDto>(`/sites/${siteId}`) });
export const useSiteDevices = (siteId: string, page: number, pageSize: number) =>
  useQuery({
    queryKey: ['monitoring', siteId, 'devices', page, pageSize],
    refetchInterval: 30_000,
    placeholderData: keepPreviousData,
    retry: (n, e) => !isTerminal(e) && n < 2,
    queryFn: () => api<ListResponse<SiteDeviceDto>>(`/sites/${siteId}/monitoring/devices?page=${page}&pageSize=${pageSize}`),
  });
export const useSiteEvents = (siteId: string, date: string, page: number, pageSize: number) =>
  useQuery({
    queryKey: ['monitoring', siteId, 'events', date, page, pageSize],
    placeholderData: keepPreviousData,
    retry: (n, e) => !isTerminal(e) && n < 2,
    queryFn: () => api<ListResponse<SiteEventDto, SiteEventsSummary>>(`/sites/${siteId}/events?page=${page}&pageSize=${pageSize}${date ? `&date=${date}` : ''}`),
  });
/** True when the org has a demo clock (`demo_now`, R5): screens hide their per-widget "mô phỏng" badges for such orgs. Unknown (loading) counts as false. */
export function useIsDemoOrg(): boolean {
  const q = useQuery({ queryKey: ['me'], queryFn: () => api<MeDto>('/auth/me'), staleTime: 60_000, refetchInterval: 60_000 });
  return q.data?.demoNow != null;
}
/** True when this (demo) org may hold one locked real vendor connection (`/auth/me.allowRealConnections`, set by migration only). Unknown counts as false. */
export function useAllowRealConnections(): boolean {
  const q = useQuery({ queryKey: ['me'], queryFn: () => api<MeDto>('/auth/me'), staleTime: 60_000, refetchInterval: 60_000 });
  return q.data?.allowRealConnections === true;
}

export function useDebouncedValue<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/** Global search (`GET /search?q=`); idle below the 2-character minimum. */
export const useSearch = (q: string) => {
  const term = q.trim();
  return useQuery({
    queryKey: ['search', term],
    enabled: term.length >= SEARCH_MIN_LENGTH,
    queryFn: () => api<SearchResponse>(`/search?${new URLSearchParams({ q: term })}`),
  });
};

/** Bell feed (`GET /notifications`). Key root `notifications`; refetches on window focus (also invalidated by realtime alert events). */
export const useNotifications = () =>
  useQuery({ queryKey: ['notifications'], queryFn: () => api<NotificationsResponse>('/notifications'), refetchOnWindowFocus: true, staleTime: 30_000 });

export const useMarkNotificationSeen = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<AlertSeenResponse>(`/alerts/${id}/seen`, { method: 'POST' }),
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['notifications'] }); },
  });
};

// ---- Tickets (maintenance board / list, D6b-1) ----
export interface TicketFilters {
  /** API range instants: `from` inclusive, `to` exclusive (core `toApiRange`). */
  from?: string; to?: string; q?: string; status?: TicketStatus; siteId?: string;
  sort?: 'createdAt' | 'updatedAt' | 'dueDate' | 'code'; order?: 'asc' | 'desc';
  page?: number; pageSize: number;
}
/** Query string of GET /tickets; empty values are omitted (pure; unit-tested). */
export function ticketQuery(f: TicketFilters): string {
  const qs = new URLSearchParams();
  if (f.from && f.to) { qs.set('from', f.from); qs.set('to', f.to); } // no range = every ticket (API `parseRange`)
  qs.set('page', String(f.page ?? 1)); qs.set('pageSize', String(f.pageSize));
  const q = f.q?.trim();
  if (q) qs.set('q', q);
  for (const k of ['status', 'siteId', 'sort', 'order'] as const) if (f[k]) qs.set(k, f[k]!);
  return qs.toString();
}
/** KPI snapshots + `byStatus` counts for the range (a one-row list: the summary does not depend on `q`/paging). */
export const useTicketSummary = (f: { from: string; to: string; siteId?: string } | null) =>
  useQuery({
    queryKey: ['ticket-summary', f], enabled: !!f, placeholderData: keepPreviousData,
    queryFn: () => api<TicketListResponse>(`/tickets?${ticketQuery({ ...f!, pageSize: 1 })}`).then((r) => r.summary!),
  });
/** Paged list (list view). `null` filters = not ready (org clock still loading). */
export const useTicketList = (f: TicketFilters | null) =>
  useQuery({ queryKey: ['tickets', 'list', f], enabled: !!f, placeholderData: keepPreviousData, queryFn: () => api<TicketListResponse>(`/tickets?${ticketQuery(f!)}`) });
/** One board column: cards of a status, page by page (`fetchNextPage` = "Tải thêm"). */
export const useTicketColumn = (status: TicketStatus, f: Omit<TicketFilters, 'status' | 'page' | 'sort' | 'order'> | null) =>
  useInfiniteQuery({
    queryKey: ['tickets', 'column', status, f], enabled: !!f, initialPageParam: 1,
    queryFn: ({ pageParam }) => api<TicketListResponse>(`/tickets?${ticketQuery({ ...f!, status, page: pageParam })}`),
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
/**
 * POST /tickets {alertId, analysisId}: idempotent per alert (an open ticket is returned unchanged, 200; a new one is 201),
 * so the caller simply opens the returned ticket either way. Refreshes alerts (status) and the ticket lists.
 */
export const useCreateTicketFromAlert = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { alertId: string; analysisId?: string }) => api<TicketDto>('/tickets', json('POST', v)),
    onSuccess: () => { for (const k of ['alerts', 'alert', 'tickets']) void qc.invalidateQueries({ queryKey: [k] }); },
  });
};

// ---- Ticket detail + mutations (maintenance drawer, D6b-2) ----
/** Every query that shows ticket data: board columns, list, KPI summary, detail. A mutation refreshes all of them. */
const invalidateTickets = (qc: ReturnType<typeof useQueryClient>) =>
  Promise.all([qc.invalidateQueries({ queryKey: ['tickets'] }), qc.invalidateQueries({ queryKey: ['ticket-summary'] }), qc.invalidateQueries({ queryKey: ['ticket'] })]);

export const useTicket = (id: string | null) =>
  useQuery({ queryKey: ['ticket', id], enabled: !!id, queryFn: () => api<TicketDetailDto>(`/tickets/${id}`) });

/** PATCH /tickets/:id: `checklist` is always the whole array; `notes` ≤ 500 (null clears). */
export const useUpdateTicket = (id: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { checklist?: ChecklistItem[]; notes?: string | null }) => api<TicketDto>(`/tickets/${id}`, json('PATCH', v)),
    onSuccess: () => invalidateTickets(qc),
  });
};

/** POST /tickets/:id/status: the server validates the transition (409 with a Vietnamese message). */
export const useChangeTicketStatus = (id: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { status: TicketStatus; note?: string }) => api<TicketDto>(`/tickets/${id}/status`, json('POST', v)),
    onSettled: () => invalidateTickets(qc),
  });
};

// ---- Maintenance create / assign / kebab actions (D6b-3) ----
const invalidateTicketsAndAlerts = (qc: ReturnType<typeof useQueryClient>) =>
  Promise.all([invalidateTickets(qc), qc.invalidateQueries({ queryKey: ['alerts'] }), qc.invalidateQueries({ queryKey: ['alert'] })]);

/** POST /tickets (manual or from an alert; idempotent per alert: an open ticket comes back unchanged). */
export const useCreateTicket = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: CreateTicketInput) => api<TicketDto>('/tickets', json('POST', v)),
    onSuccess: () => invalidateTicketsAndAlerts(qc),
  });
};

/** PATCH /tickets/:id for any ticket id given at call time (kebab menu on a card). */
export const useUpdateTicketById = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...v }: { id: string } & UpdateTicketInput) => api<TicketDto>(`/tickets/${id}`, json('PATCH', v)),
    onSettled: () => invalidateTickets(qc),
  });
};

/** POST /tickets/:id/status for any ticket id given at call time. Completing resolves the alert, so alerts refresh too. */
export const useChangeTicketStatusById = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...v }: { id: string } & ChangeTicketStatusInput) => api<TicketDto>(`/tickets/${id}/status`, json('POST', v)),
    onSettled: () => invalidateTicketsAndAlerts(qc),
  });
};

export const useTechnicians = () => useQuery({ queryKey: ['technicians'], queryFn: () => api<TechnicianDto[]>('/technicians') });

/** POST /technicians: the response carries the one-time temporary password. */
export const useCreateTechnician = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: CreateTechnicianInput) => api<CreateTechnicianResponse>('/technicians', json('POST', v)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['technicians'] }),
    gcTime: 0, // the response carries a one-time password: never keep it in the cache
  });
};

// Feature hook files (each owned by its own chunk).
export * from './onboarding-hooks';
export * from './support-hooks';
export * from './logs-hooks';
export * from './journey-hooks';

/** Impact metrics (`/reports`). `range` = VN days `yyyy-MM-dd`, `from` inclusive, `to` EXCLUSIVE; none = the API default (30 VN days ending today). */
export const useImpactMetrics = (range?: { from: string; to: string }) =>
  useQuery({
    queryKey: ['reports', 'impact', range?.from ?? null, range?.to ?? null],
    placeholderData: keepPreviousData,
    queryFn: () => api<ImpactMetrics>(range ? `/reports/impact?from=${encodeURIComponent(range.from)}&to=${encodeURIComponent(range.to)}` : '/reports/impact'),
  });
