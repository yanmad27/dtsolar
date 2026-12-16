// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/core';

const api = vi.fn();
vi.mock('@/lib/api/client', async (orig) => ({ ...(await orig<typeof import('@/lib/api/client')>()), api: (...a: unknown[]) => api(...a) }));
vi.mock('next/navigation', () => ({ useParams: () => ({}), useRouter: () => ({ push: vi.fn() }), usePathname: () => '/customers', useSearchParams: () => new URLSearchParams() }));
const ALL = ['customers:read', 'sites:read', 'sites:stage_write', 'customers:activity_write'];
let perms = ALL;
vi.mock('@/lib/api/auth', async (orig) => ({ ...(await orig<typeof import('@/lib/api/auth')>()), useAuth: () => ({ user: { id: '5', permissions: perms } }) }));

const item = (over: Record<string, unknown> = {}) => ({
  id: 'stage:7:bao_tri', kind: 'stage', customerId: '9', customerName: 'Nhà máy Cần Thơ', customerCode: 'KH-0014', siteId: '7', siteName: 'NM Cần Thơ',
  currentStage: 'van_hanh', suggestedStage: 'bao_tri', reason: 'Có phiếu bảo trì đang mở', evidence: [{ label: 'Phiếu mở', value: 'BT-12' }], since: '2026-12-01T00:00:00.000Z', days: 10, simulated: false, ...over,
});
let items: unknown[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-14T05:00:00.000Z'));
  perms = ALL; items = [item()];
  api.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/journey/suggestions')) return { items, total: items.length };
    if (url === '/sites/7/stage-transitions' && init?.method === 'POST') return { id: '1' };
    return {};
  });
});
afterEach(() => { vi.useRealTimers(); cleanup(); api.mockReset(); });

async function mount(props: Record<string, unknown> = {}) {
  const { SuggestionsList } = await import('./SuggestionsList');
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const spy = vi.spyOn(qc, 'invalidateQueries');
  render(<QueryClientProvider client={qc}><ToastProvider><SuggestionsList {...props} /></ToastProvider></QueryClientProvider>);
  return spy;
}

describe('SuggestionsList', () => {
  it('shows the stage suggestion and confirms with the suggested stage, reason as note, real today', async () => {
    const spy = await mount({ limit: 6 });
    expect(await screen.findByText('Đề xuất: chuyển sang Bảo trì')).toBeTruthy();
    expect(screen.getByText('Có phiếu bảo trì đang mở')).toBeTruthy();
    expect(screen.getByText('BT-12')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/sites/7/stage-transitions', expect.objectContaining({ method: 'POST' })));
    const call = api.mock.calls.find((c) => c[0] === '/sites/7/stage-transitions')!;
    const body = JSON.parse((call[1] as RequestInit).body as string);
    expect(body).toMatchObject({ toStage: 'bao_tri', note: 'Có phiếu bảo trì đang mở' });
    expect(body.enteredAt).toBe('2026-12-13T17:00:00.000Z'); // 14/12/2026 in Vietnam
    expect(await screen.findByText(/Đã chuyển NM Cần Thơ sang giai đoạn Bảo trì/)).toBeTruthy();
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ['journey'] })); // covers the suggestions key
  });
  it('marks simulated items "mô phỏng"', async () => {
    items = [item({ simulated: true })];
    await mount();
    expect(await screen.findByText('mô phỏng')).toBeTruthy();
  });
  it('hides Xác nhận without sites:stage_write', async () => {
    perms = ['customers:read', 'sites:read'];
    await mount();
    await screen.findByText('Đề xuất: chuyển sang Bảo trì');
    expect(screen.queryByRole('button', { name: 'Xác nhận' })).toBeNull();
  });
  it('does not fetch or render without customers:read + sites:read', async () => {
    perms = ['customers:read'];
    await mount();
    expect(screen.queryByText('Cần cập nhật')).toBeNull();
    expect(api.mock.calls.some((c) => String(c[0]).startsWith('/journey/suggestions'))).toBe(false);
  });
  it('stuck and no-activity items open the prefilled dialogs', async () => {
    items = [item({ id: 'stuck:7', kind: 'stuck_stage', currentStage: 'khao_sat', days: 45, suggestedStage: undefined, reason: 'Quá hạn' }), item({ id: 'inactive:9', kind: 'no_activity', siteId: undefined, currentStage: undefined, suggestedStage: undefined, suggestedActivityType: 'goi_dien', days: 20, reason: 'Lâu chưa liên hệ' })];
    await mount();
    expect(await screen.findByText('Đã ở giai đoạn Khảo sát 45 ngày')).toBeTruthy();
    expect(screen.getByText('Chưa có hoạt động 20 ngày')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang Báo giá' }));
    expect((await screen.findByLabelText(/Giai đoạn mới/) as HTMLSelectElement).value).toBe('bao_gia');
  });
  it('hideWhenEmpty renders nothing when there are no items', async () => {
    items = [];
    await mount({ hideWhenEmpty: true });
    await waitFor(() => expect(api).toHaveBeenCalled());
    expect(screen.queryByText('Cần cập nhật')).toBeNull();
  });
});

describe('customer list badge', () => {
  it('renders from ONE org-wide suggestions call', async () => {
    items = [item(), item({ id: 'inactive:9', kind: 'no_activity' }), item({ id: 'stage:8:x', customerId: '2' })];
    api.mockImplementation(async (url: string) => {
      if (url.startsWith('/journey/suggestions')) return { items, total: 3 };
      if (url.startsWith('/customers?')) return { items: [{ id: '9', code: 'KH-9', name: 'Khách 9', type: 'doanh_nghiep', status: 'active', siteCount: 1, capacityMwp: 1 }, { id: '3', code: 'KH-3', name: 'Khách 3', type: 'doanh_nghiep', status: 'active', siteCount: 1, capacityMwp: 1 }], total: 2, page: 1, pageSize: 10, summary: { total: 2, enterprise: 2, active: 2, newLast7Days: { total: 0, enterprise: 0, active: 0 }, kpis: {} } };
      return { orgNow: '2025-01-20T05:00:00.000Z' };
    });
    const { default: Page } = await import('../../app/(app)/customers/page');
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><ToastProvider><Page /></ToastProvider></QueryClientProvider>);
    const badge = await screen.findByTestId('needs-update');
    expect(badge.getAttribute('title')).toBe('Cần cập nhật: 2 mục');
    expect(screen.getAllByTestId('needs-update')).toHaveLength(1);
    expect(api.mock.calls.filter((c) => String(c[0]).startsWith('/journey/suggestions'))).toHaveLength(1);
    expect(String(api.mock.calls.find((c) => String(c[0]).startsWith('/journey/suggestions'))![0])).toContain('limit=100');
  });
});
