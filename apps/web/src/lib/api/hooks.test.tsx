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
const { EMPTY_WINDOW_MS, POLL_MS, monitoringPoll, useSiteMonitoring } = await import('./hooks');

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
