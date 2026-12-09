// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ToastProvider } from '@/core';

const api = vi.fn();
vi.mock('@/lib/api/client', async (orig) => ({ ...(await orig<typeof import('@/lib/api/client')>()), api: (...a: unknown[]) => api(...a) }));
vi.mock('next/navigation', () => ({ useParams: () => ({ id: '42' }), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/core', async (orig) => ({ ...(await orig<typeof import('@/core')>()), usePermission: () => true }));

const kpi = (current: number, previous: number, deltaPct: number | null) => ({ current, previous, delta: current - previous, deltaPct });
const cust = (i: number, over = {}) => ({
  id: String(i), code: `KH-${i}`, name: `Khách ${i}`, type: 'doanh_nghiep', status: 'active', taxCode: null, contactName: 'Nguyễn Văn Minh', contactSalutation: 'Anh',
  contactTitle: 'Giám đốc kỹ thuật', phone: '0903 123 456', email: 'minh@x.vn', address: null, province: 'TP. Hồ Chí Minh', notes: null, siteCount: 12, capacityMwp: 18.5,
  createdAt: '', updatedAt: '', ...over,
});
const list = (items = [cust(1), cust(2)], total = 126) => ({
  items, total, page: 1, pageSize: 10,
  summary: { total: 126, enterprise: 98, active: 113, newLast7Days: { total: 5, enterprise: 4, active: 6 }, kpis: { total: kpi(126, 121, 4.1), enterprise: kpi(98, 94, 4.3), active: kpi(113, 107, 5.6) } },
});
const urls = () => api.mock.calls.map((c) => String(c[0]));
const lastList = () => urls().filter((u) => u.startsWith('/customers?')).at(-1)!;

function wrap(ui: ReactNode) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>);
}
beforeEach(() => {
  api.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url === '/auth/me') return { orgNow: '2025-01-20T05:00:00.000Z' };
    if (url.startsWith('/customers?')) return list();
    if (url === '/customers' && init?.method === 'POST') return cust(99, { name: 'Mới' });
    if (url === '/customers/42') return { ...cust(42), sites: { total: 1, capacityMwp: 0.5, items: [{ id: '7', name: 'NM A', capacityKwp: 500, connectorVendor: 'growatt', status: 'dang_hoat_dong' }] } };
    if (url === '/customers/404') throw new (await import('@/lib/api/client')).HttpError(404, 'Không tìm thấy');
    return {};
  });
});
afterEach(() => { cleanup(); api.mockReset(); });

async function page() {
  const { default: P } = await import('./page');
  wrap(<P />);
  await screen.findByText('Khách 1', { selector: 'b' });
}

describe('customers list', () => {
  it('shows KPI cards with ▲ deltas in vi-VN and sends the 7-day window', async () => {
    await page();
    expect(screen.getByText('126')).toBeTruthy();
    expect(screen.getByText('+5 (+4,1%)')).toBeTruthy();
    expect(screen.getByText('+6 (+5,6%)')).toBeTruthy();
    expect(screen.getAllByText('▲').length).toBe(3);
    expect(screen.getAllByText('so với 7 ngày trước').length).toBe(3);
    expect(lastList()).toContain('from=2025-01-13T17%3A00%3A00.000Z');
    expect(lastList()).toContain('to=2025-01-20T17%3A00%3A00.000Z');
  });

  it('sort headers map to the API sort param', async () => {
    await page();
    fireEvent.click(screen.getByRole('button', { name: /Tên khách hàng/ }));
    await waitFor(() => expect(lastList()).toContain('sort=name%3Aasc'));
    fireEvent.click(screen.getByRole('button', { name: /Tên khách hàng/ }));
    await waitFor(() => expect(lastList()).toContain('sort=name%3Adesc'));
    fireEvent.click(screen.getByRole('button', { name: /Số công trình/ }));
    await waitFor(() => expect(lastList()).toContain('sort=siteCount%3Aasc'));
    fireEvent.click(screen.getByRole('button', { name: /Công suất/ }));
    await waitFor(() => expect(lastList()).toContain('sort=capacity%3Aasc'));
  });

  it('pagination footer, page-size options and page param', async () => {
    await page();
    expect(screen.getByText(/Hiển thị 1 – 10 trên 126 khách hàng/)).toBeTruthy();
    const size = screen.getByLabelText('Số dòng mỗi trang') as HTMLSelectElement;
    expect([...size.options].map((o) => o.textContent)).toEqual(['10 / trang', '20 / trang', '50 / trang']);
    expect(screen.getByLabelText('Trang 13')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Trang 2'));
    await waitFor(() => expect(lastList()).toContain('page=2'));
    fireEvent.change(size, { target: { value: '20' } });
    await waitFor(() => expect(lastList()).toMatch(/pageSize=20/));
  });

  it('filters call the API and "Đặt lại bộ lọc" clears them', async () => {
    await page();
    expect(screen.queryByText('Đặt lại bộ lọc')).toBeNull();
    fireEvent.change(screen.getByLabelText('Trạng thái:'), { target: { value: 'inactive' } });
    fireEvent.change(screen.getByLabelText('Loại khách hàng:'), { target: { value: 'ho_san_xuat' } });
    await waitFor(() => expect(lastList()).toMatch(/status=inactive.*type=ho_san_xuat|type=ho_san_xuat.*status=inactive/));
    fireEvent.click(screen.getByText('Đặt lại bộ lọc'));
    await waitFor(() => expect(lastList()).not.toContain('status='));
    expect(lastList()).not.toContain('type=');
  });

  it('detail panel shows the contact like design 04 and links to the detail page', async () => {
    await page();
    const panel = screen.getByRole('complementary', { name: 'Chi tiết' });
    expect(within(panel).getByText(/Anh Nguyễn Văn Minh/)).toBeTruthy();
    expect(within(panel).getByText('Giám đốc kỹ thuật')).toBeTruthy();
    expect(within(panel).getByText('0903 123 456')).toBeTruthy();
    expect(within(panel).getByText('18,50 MWp')).toBeTruthy();
    expect(within(panel).getByText('12')).toBeTruthy();
    expect(within(panel).getByRole('link', { name: /Xem chi tiết khách hàng/ }).getAttribute('href')).toBe('/customers/1');
  });

  it('"Thêm khách hàng": validates, POSTs, then the list refetches', async () => {
    await page();
    fireEvent.click(screen.getByRole('button', { name: /Thêm khách hàng/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Lưu khách hàng' }));
    expect(await screen.findByText('Tên khách hàng là bắt buộc')).toBeTruthy();
    expect(api.mock.calls.some((c) => c[0] === '/customers')).toBe(false);
    fireEvent.change(screen.getByLabelText(/^Tên khách hàng/, { selector: 'input#cf-name' }), { target: { value: 'Mới' } });
    const before = urls().filter((u) => u.startsWith('/customers?')).length;
    fireEvent.click(screen.getByRole('button', { name: 'Lưu khách hàng' }));
    await waitFor(() => expect(api.mock.calls.some((c) => c[0] === '/customers' && c[1]?.method === 'POST')).toBe(true));
    const post = api.mock.calls.find((c) => c[0] === '/customers')![1];
    expect(JSON.parse(post.body).name).toBe('Mới');
    await waitFor(() => expect(urls().filter((u) => u.startsWith('/customers?')).length).toBeGreaterThan(before));
  });
});

describe('customer detail page', () => {
  it('renders contact, sites and totals', async () => {
    const { default: P } = await import('./[id]/page');
    wrap(<P />);
    expect(await screen.findByText('Anh Nguyễn Văn Minh')).toBeTruthy();
    expect(screen.getByText('NM A')).toBeTruthy();
    expect(screen.getByText('Công trình (1 · 0,50 MWp)')).toBeTruthy();
  });
  it('shows a Vietnamese not-found state for unknown ids', async () => {
    vi.doMock('next/navigation', () => ({ useParams: () => ({ id: '404' }) }));
    vi.resetModules();
    const { default: P } = await import('./[id]/page');
    wrap(<P />);
    expect(await screen.findByText('Không tìm thấy khách hàng')).toBeTruthy();
  });
});
