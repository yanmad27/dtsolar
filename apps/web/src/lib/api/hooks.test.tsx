// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { SiteMonitoringDto } from '@dt/shared';

const api = vi.fn();
vi.mock('./client', async () => {
  class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
  return { api: (...a: unknown[]) => api(...a), HttpError };
});
const { HttpError } = await import('./client');
const { EMPTY_WINDOW_MS, POLL_MS, monitoringPoll, useSiteMonitoring, useMarkAlertSeen } = await import('./hooks');

afterEach(() => { cleanup(); api.mockReset(); });
const dto = (o: Partial<SiteMonitoringDto>) => ({ generating: false, hasData: true, inverters: [{}], ...o }) as SiteMonitoringDto;

describe('monitoringPoll', () => {
  it('polls while generating', () => {
    expect(monitoringPoll(dto({ generating: true }), null, undefined, 0).interval).toBe(POLL_MS);
  });
  it('stops on 404/403 even with cached generating: true', () => {
    expect(monitoringPoll(dto({ generating: true }), new HttpError(404, 'x'), undefined, 0).interval).toBe(false);
    expect(monitoringPoll(dto({ generating: true }), new HttpError(403, 'x'), undefined, 0).interval).toBe(false);
  });
  it('keeps polling on a transient error while generating', () => {
    expect(monitoringPoll(dto({ generating: true }), new HttpError(500, 'x'), undefined, 0).interval).toBe(POLL_MS);
  });
  it('bounds the empty-data window by elapsed time, not success count', () => {
    const empty = dto({ hasData: false });
    const first = monitoringPoll(empty, null, undefined, 1000);
    expect(first).toEqual({ interval: POLL_MS, firstEmptyAt: 1000 });
    expect(monitoringPoll(empty, new HttpError(500, 'x'), 1000, 1000 + EMPTY_WINDOW_MS - 1).interval).toBe(POLL_MS);
    expect(monitoringPoll(empty, new HttpError(500, 'x'), 1000, 1000 + EMPTY_WINDOW_MS).interval).toBe(false);
  });
  it('does not poll settled data and resets the window', () => {
    expect(monitoringPoll(dto({}), null, 5, 10)).toEqual({ interval: false, firstEmptyAt: undefined });
  });
});

describe('useSiteMonitoring', () => {
  it('does not retry a 404', async () => {
    api.mockRejectedValue(new HttpError(404, 'nf'));
    const qc = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useSiteMonitoring('9', 'day', ''), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(api).toHaveBeenCalledTimes(1);
  });
});

describe('alertQuery', () => {
  it('passes sort order', async () => {
    const { alertQuery } = await import('./hooks');
    expect(alertQuery({ sort: 'detectedAt', order: 'asc', page: 1, pageSize: 8 })).toBe('page=1&pageSize=8&sort=detectedAt&order=asc');
  });
  it('omits empty filters and keeps paging', async () => {
    const { alertQuery } = await import('./hooks');
    expect(alertQuery({ siteId: '', type: '', severity: 'cao', status: '', page: 2, pageSize: 8 })).toBe('page=2&pageSize=8&severity=cao');
  });
});

describe('useAllSites', () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
  );
  const page = (from: number, n: number, total: number) => ({ items: Array.from({ length: n }, (_, i) => ({ id: String(from + i), name: `S${from + i}` })), total, page: 1, pageSize: 100 });

  it('requests page 2 when total > 100 and stops on the short page', async () => {
    api.mockResolvedValueOnce(page(1, 100, 158)).mockResolvedValueOnce(page(101, 58, 158));
    const { useAllSites } = await import('./hooks');
    const { result } = renderHook(() => useAllSites(), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(158));
    expect(api.mock.calls.map((c) => c[0])).toEqual(['/sites?page=1&pageSize=100', '/sites?page=2&pageSize=100']);
  });
  it('terminates on an empty page even when total overstates', async () => {
    api.mockResolvedValueOnce(page(1, 100, 250)).mockResolvedValueOnce(page(101, 0, 250));
    const { useAllSites } = await import('./hooks');
    const { result } = renderHook(() => useAllSites(), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(100));
    expect(api).toHaveBeenCalledTimes(2);
  });
  it('ends on items.length >= total alone for an exact multiple (200 sites = 2 full pages)', async () => {
    api.mockResolvedValueOnce(page(1, 100, 200)).mockResolvedValueOnce(page(101, 100, 200));
    const { useAllSites } = await import('./hooks');
    const { result } = renderHook(() => useAllSites(), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(200));
    expect(api).toHaveBeenCalledTimes(2);
  });
  it('makes a single request when everything fits one page', async () => {
    api.mockResolvedValueOnce(page(1, 3, 3));
    const { useAllSites } = await import('./hooks');
    const { result } = renderHook(() => useAllSites(), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(3));
    expect(api).toHaveBeenCalledTimes(1);
  });
  it('surfaces an error as a rejected query', async () => {
    api.mockResolvedValueOnce(page(1, 100, 158)).mockRejectedValueOnce(new HttpError(500, 'boom'));
    const { useAllSites } = await import('./hooks');
    const { result } = renderHook(() => useAllSites(), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error?.message).toBe('boom');
    expect(result.current.data).toBeUndefined();
  });
});

describe('useMarkAlertSeen (#194 bell badge)', () => {
  it('records per-user seen state and refreshes the bell feed', async () => {
    api.mockResolvedValue({});
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = vi.spyOn(qc, 'invalidateQueries');
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useMarkAlertSeen(), { wrapper });
    result.current.mutate({ id: '7', seen: true });
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['notifications'] }));
    expect(api.mock.calls.map((c) => [c[0], (c[1] as { method?: string } | undefined)?.method])).toEqual([['/alerts/7', 'PATCH'], ['/alerts/7/seen', 'POST']]);
  });
});
