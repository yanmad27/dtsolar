// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/core';

const api = vi.fn();
let perms = ['customers:read', 'customers:activity_write', 'sites:stage_write', 'files:read', 'files:write'];
vi.mock('@/lib/api/client', async (orig) => ({ ...(await orig<typeof import('@/lib/api/client')>()), api: (...a: unknown[]) => api(...a) }));
vi.mock('@/lib/api/auth', async (orig) => ({ ...(await orig<typeof import('@/lib/api/auth')>()), useAuth: () => ({ user: { id: '5', permissions: perms } }) }));

const dates = (over: Record<string, unknown> = {}) => ({ tu_van: null, khao_sat: null, bao_gia: null, lap_dat: null, van_hanh: null, bao_tri: null, ...over });
let journey: Record<string, unknown>;
const baseJourney = () => ({
  customerId: '9', truncated: false,
  sites: [{ id: '7', code: 'LA1', name: 'Long An 1', lifecycleStage: 'van_hanh', commissioningDate: '2024-03-05', projectPath: '/projects/7',
    stageDates: dates({ khao_sat: { enteredAt: '2024-01-10T00:00:00.000Z', estimated: false }, van_hanh: { enteredAt: '2024-03-05T00:00:00.000Z', estimated: true } }) }],
  events: [
    { key: 'activity:1', kind: 'activity', occurredAt: '2024-01-02T00:00:00.000Z', siteId: null, title: 'Gọi điện', detail: 'Khách quan tâm', actor: { id: '3', fullName: 'Admin' }, source: 'demo', ref: { activityId: '1' }, meta: { activityType: 'goi_dien' } },
    { key: 'stage:2', kind: 'stage_changed', occurredAt: '2024-01-10T00:00:00.000Z', siteId: '7', title: 'Chuyển giai đoạn (Long An 1)', detail: null, actor: null, source: 'demo', ref: { siteId: '7' }, meta: { fromStage: 'tu_van', toStage: 'khao_sat' } },
    { key: 'alert:3', kind: 'alert', occurredAt: '2025-01-10T03:00:00.000Z', siteId: '7', title: 'Sản lượng giảm', detail: null, actor: null, source: 'system', ref: { alertId: '3' }, meta: { severity: 'cao' } },
    { key: 'activity:4', kind: 'activity', occurredAt: '2025-01-15T00:00:00.000Z', siteId: '7', title: 'Ghi chú', detail: 'Của tôi', actor: { id: '5', fullName: 'Tôi' }, source: 'manual', ref: { activityId: '4', siteId: '7' }, meta: { activityType: 'ghi_chu' } },
  ],
});

beforeEach(() => {
  journey = baseJourney();
  api.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/customers/9/journey') return journey;
    if (url === '/auth/me') return { orgNow: '2025-01-20T05:00:00.000Z', demoNow: '2025-01-20T05:00:00.000Z' };
    if (url.startsWith('/files')) return { items: [], total: 0 };
    if (url === '/sites/7/stage-transitions' && init?.method === 'POST') return { id: '10' };
    if (url === '/customers/9/activities' && init?.method === 'POST') return { id: '11', customerId: '9', siteId: null, type: 'goi_dien', occurredAt: '', note: null, source: 'manual', actor: null, createdAt: '', updatedAt: '' };
    return {};
  });
});
afterEach(() => { cleanup(); api.mockReset(); perms = ['customers:read', 'customers:activity_write', 'sites:stage_write', 'files:read', 'files:write']; });

async function section() {
  const { JourneySection } = await import('./JourneySection');
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(qc, 'invalidateQueries');
  render(<QueryClientProvider client={qc}><ToastProvider><JourneySection customerId="9" /></ToastProvider></QueryClientProvider>);
  await screen.findByText('Long An 1', { selector: 'span' });
  return spy;
}
const calls = (m: string) => api.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === m);

describe('customer journey', () => {
  it('renders sites with stage dates (estimated ~, unknown —), link, and the timeline in order with mô phỏng marks', async () => {
    await section();
    const strip = screen.getByLabelText('Các giai đoạn của công trình');
    const cells = within(strip).getAllByRole('listitem').map((li) => li.textContent);
    expect(cells[1]).toContain('10/01/2024');
    expect(cells[4]).toContain('~05/03/2024');
    expect(cells[0]).toContain('—');
    expect(within(strip).getByText('~05/03/2024').getAttribute('title')).toBe('ước tính');
    expect((screen.getByRole('link', { name: /Mở công trình/ }) as HTMLAnchorElement).getAttribute('href')).toBe('/projects/7');
    const dateOrder = Array.from(document.querySelectorAll('ol[role="list"] > li')).map((li) => li.textContent ?? '');
    const idx = ['Khách quan tâm', 'Chuyển giai đoạn', 'Sản lượng giảm', 'Của tôi'].map((t) => dateOrder.findIndex((x) => x.includes(t)));
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
    expect(idx.every((i) => i >= 0)).toBe(true);
    expect(screen.getAllByText('mô phỏng')).toHaveLength(2);
    expect(screen.getByText('Cao')).toBeTruthy();
    expect(screen.getAllByText('Gọi điện').length).toBeGreaterThanOrEqual(1);
  });
  it('shows the truncation note', async () => {
    journey.truncated = true;
    await section();
    expect(screen.getByText(/một số sự kiện cũ hơn đã được ẩn/)).toBeTruthy();
  });
  it('permission: no write → no add/stage/edit controls', async () => {
    perms = ['customers:read'];
    await section();
    expect(screen.queryByRole('button', { name: /Thêm hoạt động/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Chuyển giai đoạn' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sửa hoạt động' })).toBeNull();
  });
  it('edit/delete only on my own manual activity', async () => {
    await section();
    expect(screen.getAllByRole('button', { name: 'Sửa hoạt động' })).toHaveLength(1);
  });
  it('activity dialog defaults the date to the org clock and posts the activity + invalidates the journey', async () => {
    const spy = await section();
    fireEvent.click(screen.getByRole('button', { name: /Thêm hoạt động/ }));
    const date = (await screen.findByLabelText(/^Ngày/)) as HTMLInputElement;
    await waitFor(() => expect(date.value).toBe('20/01/2025'));
    fireEvent.change(screen.getByLabelText(/Loại hoạt động/), { target: { value: 'gap_mat' } });
    fireEvent.change(screen.getByLabelText('Ghi chú'), { target: { value: ' Họp tại site ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu hoạt động' }));
    await waitFor(() => expect(calls('POST')).toHaveLength(1));
    const [url, init] = calls('POST')[0];
    expect(url).toBe('/customers/9/activities');
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({ type: 'gap_mat', occurredAt: '2025-01-19T17:00:00.000Z', siteId: null, note: 'Họp tại site' });
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['journey'] }));
  });
  it('stage dialog posts the transition and invalidates site + journey queries', async () => {
    const spy = await section();
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển giai đoạn' }));
    fireEvent.change(await screen.findByLabelText(/Giai đoạn mới/), { target: { value: 'bao_tri' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Chuyển giai đoạn' }).at(-1)!);
    await waitFor(() => expect(calls('POST')).toHaveLength(1));
    const [url, init] = calls('POST')[0];
    expect(url).toBe('/sites/7/stage-transitions');
    expect(JSON.parse((init as RequestInit).body as string)).toMatchObject({ toStage: 'bao_tri', enteredAt: '2025-01-19T17:00:00.000Z', note: null });
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['sites'] }));
    expect(spy).toHaveBeenCalledWith({ queryKey: ['journey'] });
  });
  it('stage dialog shows the API 409 message', async () => {
    const { HttpError } = await import('@/lib/api/client');
    api.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/customers/9/journey') return journey;
      if (url === '/auth/me') return { orgNow: '2025-01-20T05:00:00.000Z', demoNow: null };
      if (init?.method === 'POST') throw new HttpError(409, 'Công trình đã ở giai đoạn này');
      return { items: [], total: 0 };
    });
    await section();
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển giai đoạn' }));
    fireEvent.change(await screen.findByLabelText(/Giai đoạn mới/), { target: { value: 'bao_tri' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Chuyển giai đoạn' }).at(-1)!);
    expect((await screen.findByRole('alert')).textContent).toBe('Công trình đã ở giai đoạn này');
  });
});
