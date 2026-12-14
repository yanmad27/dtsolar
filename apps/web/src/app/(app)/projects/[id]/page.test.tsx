// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/core';

const api = vi.fn();
let perms = ['alerts:read', 'tickets:read', 'files:read', 'sites:stage_write'];
vi.mock('@/lib/api/client', async (orig) => ({ ...(await orig<typeof import('@/lib/api/client')>()), api: (...a: unknown[]) => api(...a) }));
let paramId = '7';
vi.mock('next/navigation', () => ({ useParams: () => ({ id: paramId }), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/api/auth', async (orig) => ({ ...(await orig<typeof import('@/lib/api/auth')>()), useAuth: () => ({ user: { permissions: perms } }) }));

const site = {
  id: '7', name: 'NM ĐMT Long An 1', code: 'LA1', capacityKwp: 5200, lifecycleStage: 'bao_tri', status: 'giam_hieu_suat', isDraft: false,
  connectorVendor: 'sungrow', vendors: ['sungrow'], connectionStatus: 'da_ket_noi', commissioningDate: '2024-03-05', address: null, province: 'Long An',
  telemetrySource: 'simulated', customer: { id: '9', code: 'KH-0009', name: 'Công ty Long An', province: 'Long An' },
  stageDates: { tu_van: null, khao_sat: null, bao_gia: null, lap_dat: null, van_hanh: { enteredAt: '2024-03-05T00:00:00.000Z', estimated: false }, bao_tri: { enteredAt: '2025-01-10T00:00:00.000Z', estimated: true } },
  devices: [{ id: '1', type: 'inverter', vendor: 'sungrow', model: 'SG110', serial: 'INV-02-XYZ', ratedKw: 110 }],
};
const alert = { id: '55', title: 'Sản lượng giảm', severity: 'cao', detectedAt: '2025-01-10T03:00:00.000Z', simulated: true };
const ticket = { id: '66', code: 'BT-1', title: 'Kiểm tra inverter', status: 'dang_xu_ly', createdAt: '2025-01-11T06:00:00.000Z' };

beforeEach(() => {
  api.mockImplementation(async (url: string) => {
    if (url === '/sites/7') return site;
    if (url === '/sites/404') throw new (await import('@/lib/api/client')).HttpError(404, 'Không tìm thấy');
    if (url.startsWith('/alerts?')) return { items: [alert], total: 1, page: 1, pageSize: 5 };
    if (url.startsWith('/tickets?')) return { items: [ticket], total: 1, page: 1, pageSize: 50 };
    if (url.startsWith('/files')) return { items: [], total: 0 };
    return {};
  });
});
afterEach(() => { cleanup(); api.mockReset(); paramId = '7'; perms = ['alerts:read', 'tickets:read', 'files:read', 'sites:stage_write']; });

async function page() {
  const { default: P } = await import('./page');
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><P /></ToastProvider></QueryClientProvider>);
}
const hrefOf = (name: string | RegExp) => (screen.getByRole('link', { name }) as HTMLAnchorElement).getAttribute('href');

describe('project hub', () => {
  it('shows the site, customer, stepper, alerts and tickets with deep links', async () => {
    await page();
    await screen.findByRole('heading', { name: 'NM ĐMT Long An 1' });
    expect(hrefOf('Công ty Long An')).toBe('/customers/9');
    expect(hrefOf(/Xem giám sát/)).toBe('/sites/7/monitoring');
    expect(await screen.findByText('Sản lượng giảm')).toBeTruthy();
    expect(hrefOf('Sản lượng giảm')).toBe('/alerts-analysis?alert=55');
    expect(hrefOf('Tất cả phiếu')).toBe('/maintenance?siteId=7');
    expect(hrefOf('Tất cả cảnh báo')).toBe('/alerts-analysis?siteId=7');
    expect(hrefOf('BT-1')).toBe('/maintenance?ticket=66');
    expect(screen.getByText('INV-02-XYZ')).toBeTruthy();
    expect(screen.getByText('Đang xử lý')).toBeTruthy();
    expect(document.querySelector('li[aria-current="step"]')?.textContent).toMatch(/Bảo trì/);
    const t = api.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith('/tickets?'));
    expect(t.some((u) => u.includes('siteId=7') && u.includes('order=asc') && /pageSize=1(&|$)/.test(u))).toBe(true);
    expect(t.some((u) => u.includes('siteId=7') && u.includes('order=desc') && u.includes('pageSize=8'))).toBe(true);
  });
  it('stepper shows stage dates (estimated marked) and the stage action is permission-gated', async () => {
    await page();
    await screen.findByRole('heading', { name: 'NM ĐMT Long An 1' });
    expect(screen.getAllByText('05/03/2024').length).toBeGreaterThan(0);
    expect(screen.getByText('~10/01/2025')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Chuyển giai đoạn' })).toBeTruthy();
  });
  it('hides the stage action without sites:stage_write', async () => {
    perms = ['files:read'];
    await page();
    await screen.findByRole('heading', { name: 'NM ĐMT Long An 1' });
    expect(screen.queryByRole('button', { name: 'Chuyển giai đoạn' })).toBeNull();
  });
  it('without alerts/tickets permission no alerts or tickets requests are made', async () => {
    perms = ['files:read'];
    await page();
    await screen.findByRole('heading', { name: 'NM ĐMT Long An 1' });
    expect(api.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith('/alerts') || u.startsWith('/tickets'))).toEqual([]);
  });
  it('404 -> not-found state', async () => {
    paramId = '404';
    await page();
    expect(await screen.findByText('Không tìm thấy công trình')).toBeTruthy();
  });
});
