// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ToastProvider } from '@/core';

const api = vi.fn();
vi.mock('@/lib/api/client', async (orig) => ({ ...(await orig<typeof import('@/lib/api/client')>()), api: (...a: unknown[]) => api(...a) }));
let paramId = '42';
vi.mock('next/navigation', () => ({ useParams: () => ({ id: paramId }), useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/api/auth', async (orig) => ({ ...(await orig<typeof import('@/lib/api/auth')>()), useAuth: () => ({ user: { id: '1', permissions: [] } }) }));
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
    if (url === '/customers/42') return { ...cust(42), sites: { total: 1, capacityMwp: 0.5, items: [{ id: '7', name: 'NM A', capacityKwp: 500, connectorVendor: 'growatt', status: 'dang_hoat_dong', lifecycleStage: 'bao_tri' }] } };
    if (url.endsWith('/journey')) return { customerId: '42', sites: [], events: [], truncated: false };
    if (url === '/customers/404') throw new (await import('@/lib/api/client')).HttpError(404, 'Không tìm thấy');
    return {};
  });
});
afterEach(() => { cleanup(); api.mockReset(); paramId = '42'; });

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
    expect(screen.getAllByText('so với 7 ngày trước').length).toBe(1); // first card only (design 04)
    expect(lastList()).toContain('from=2025-01-13T17%3A00%3A00.000Z');
    expect(lastList()).toContain('to=2025-01-20T17%3A00%3A00.000Z');
  });

  it('sort headers map to the API sort param', async () => {
    await page();
    fireEvent.click(screen.getByRole('button', { name: /Tên khách hàng/ }));
    await waitFor(() => expect(lastList()).toContain('sort=name%3Aasc'));
    fireEvent.click(screen.getByRole('button', { name: /Tên khách hàng/ }));
    await waitFor(() => expect(lastList()).toContain('sort=name%3Adesc'));
    fireEvent.click(screen.getByRole('button', { name: /Loại/ }));
    await waitFor(() => expect(lastList()).toContain('sort=type%3Aasc'));
    fireEvent.click(screen.getByRole('button', { name: /Khu vực/ }));
    await waitFor(() => expect(lastList()).toContain('sort=province%3Aasc'));
    expect(screen.queryByRole('button', { name: /Số công trình/ })).toBeNull(); // design 04: no arrow on this column
    fireEvent.click(screen.getByRole('button', { name: /Công suất/ }));
    await waitFor(() => expect(lastList()).toContain('sort=capacity%3Aasc'));
  });

  it('pagination footer, page-size options and page param', async () => {
    await page();
    expect(screen.getByText(/Hiển thị 1–10 trong 126 khách hàng/)).toBeTruthy();
    const size = screen.getByLabelText('Số dòng mỗi trang') as HTMLSelectElement;
    expect([...size.options].map((o) => o.textContent)).toEqual(['10 / trang', '20 / trang', '50 / trang']);
    expect(screen.getByLabelText('Trang 13')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Trang 2'));
    await waitFor(() => expect(lastList()).toContain('page=2'));
    fireEvent.change(size, { target: { value: '20' } });
    await waitFor(() => expect(lastList()).toMatch(/pageSize=20/));
  });

  it('row action buttons keep a 24px hit area', async () => {
    await page();
    for (const name of ['Xem Khách 1', 'Sửa Khách 1', 'Thêm thao tác Khách 1']) {
      expect(screen.getAllByLabelText(name)[0].className).toContain('size-6');
    }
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
    expect((screen.getByRole('link', { name: 'NM A' }) as HTMLAnchorElement).getAttribute('href')).toBe('/projects/7');
    expect(screen.getByText('Giai đoạn')).toBeTruthy();
    expect(screen.getByText('Bảo trì')).toBeTruthy();
  });
  it('shows a Vietnamese not-found state for unknown ids', async () => {
    paramId = '404';
    const { default: P } = await import('./[id]/page');
    wrap(<P />);
    expect(await screen.findByText('Không tìm thấy khách hàng')).toBeTruthy();
  });
  it('not-found state shows the trace id when the API returns one', async () => {
    paramId = '404';
    const base = api.getMockImplementation()!;
    api.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/customers/404') throw new (await import('@/lib/api/client')).HttpError(404, 'Không tìm thấy', undefined, 'trace-404-abcdef');
      return base(url, init);
    });
    const { default: P } = await import('./[id]/page');
    wrap(<P />);
    expect(await screen.findByText('trace-404-abcdef')).toBeTruthy();
    expect(screen.getByText(/Mã theo dõi/)).toBeTruthy();
  });
  it('a malformed id is the same not-found state', async () => {
    paramId = 'abc';
    api.mockImplementation(async (url: string) => { if (url === '/customers/abc') throw new (await import('@/lib/api/client')).HttpError(404, 'Không tìm thấy'); return {}; });
    const { default: P } = await import('./[id]/page');
    wrap(<P />);
    expect(await screen.findByText('Không tìm thấy khách hàng')).toBeTruthy();
  });
});

describe('customers list: errors, clock and edit', () => {
  it('org clock failure shows an error with "Thử lại" and recovers', async () => {
    let fail = true;
    const base = api.getMockImplementation()!;
    api.mockImplementation(async (url: string, init?: RequestInit) => { if (url === '/auth/me' && fail) throw new Error('x'); return base(url, init); });
    const { default: P } = await import('./page');
    wrap(<P />);
    expect(await screen.findByText('Không tải được thời gian hệ thống của tổ chức.')).toBeTruthy();
    expect(urls().some((u) => u.startsWith('/customers?'))).toBe(false); // clock gate holds
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: /Thử lại/ }));
    expect(await screen.findByText('Khách 1', { selector: 'b' })).toBeTruthy();
  });

  it('list is not requested until the clock is ready', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const base = api.getMockImplementation()!;
    api.mockImplementation(async (url: string, init?: RequestInit) => { if (url === '/auth/me') await gate; return base(url, init); });
    const { default: P } = await import('./page');
    wrap(<P />);
    await new Promise((r) => setTimeout(r, 30));
    expect(urls().some((u) => u.startsWith('/customers?'))).toBe(false);
    release();
    expect(await screen.findByText('Khách 1', { selector: 'b' })).toBeTruthy();
    expect(lastList()).toContain('from=');
  });

  it('delete rejected by the API (409) shows its message instead of failing silently', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const base = api.getMockImplementation()!;
    api.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE') throw new (await import('@/lib/api/client')).HttpError(409, 'Khách hàng còn công trình, không thể xóa');
      return base(url, init);
    });
    await page();
    fireEvent.click(screen.getAllByRole('button', { name: /Thêm thao tác Khách 1/ })[0]);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Xóa' }));
    expect(await screen.findByText('Khách hàng còn công trình, không thể xóa')).toBeTruthy();
    expect(screen.getByText('Không xóa được khách hàng')).toBeTruthy();
  });

  it('drawer 409 shows the full trace id (wrappable) with a copy button', async () => {
    const base = api.getMockImplementation()!;
    const id = 'f3a9c2d1-7b4e-4c55-9d0a-123456789abc';
    api.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url === '/customers') throw new (await import('@/lib/api/client')).HttpError(409, 'Mã khách hàng đã tồn tại', undefined, id);
      return base(url, init);
    });
    await page();
    fireEvent.click(screen.getByRole('button', { name: /Thêm khách hàng/ }));
    fireEvent.change(await screen.findByLabelText(/^Tên khách hàng/, { selector: 'input#cf-name' }), { target: { value: 'A' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu khách hàng' }));
    expect(await screen.findByText('Mã khách hàng đã tồn tại')).toBeTruthy();
    const code = screen.getByText(id);
    const line = code.closest('[data-trace-id]')!;
    expect(line.className).toContain('flex-wrap');
    expect(line.className).toContain('[&_code]:break-all');
    expect(screen.getByRole('button', { name: 'Sao chép mã theo dõi' })).toBeTruthy();
  });

  it('KPI tiles state that newLast7Days counts creations', async () => {
    await page();
    expect(screen.getByText('5 khách hàng tạo mới trong 7 ngày qua')).toBeTruthy();
    expect(screen.getByText('4 khách hàng doanh nghiệp tạo mới trong 7 ngày qua')).toBeTruthy();
    expect(screen.getByText('6 khách hàng đang hoạt động tạo mới trong 7 ngày qua')).toBeTruthy();
  });

  it('"Đã xóa" view lists deleted customers (deleted=true) and "Khôi phục" POSTs restore after confirm', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const base = api.getMockImplementation()!;
    api.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/customers?') && url.includes('deleted=true')) return list([cust(7, { name: 'Khách đã xóa', deletedAt: '2025-01-19T00:00:00.000Z' })], 1);
      if (url === '/customers/7/restore' && init?.method === 'POST') return cust(7, { name: 'Khách đã xóa' });
      return base(url, init);
    });
    await page();
    expect(lastList()).not.toContain('deleted=');
    fireEvent.change(screen.getByLabelText('Hiển thị:'), { target: { value: 'deleted' } });
    expect(await screen.findByText('Khách đã xóa', { selector: 'b' })).toBeTruthy();
    expect(lastList()).toContain('deleted=true');
    expect(screen.queryByRole('button', { name: /Thêm khách hàng/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Sửa/ })).toBeNull();
    expect(screen.getByText('Đã xóa 19/01/2025')).toBeTruthy();
    expect(screen.queryByText('Đang hoạt động', { selector: 'span span' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Khôi phục Khách đã xóa' }));
    await waitFor(() => expect(api.mock.calls.some((c) => c[0] === '/customers/7/restore' && c[1]?.method === 'POST')).toBe(true));
    expect(confirm).toHaveBeenCalledWith('Khôi phục khách hàng "Khách đã xóa"?');
    expect(await screen.findByText('Đã khôi phục khách hàng')).toBeTruthy();
  });

  it('deleted chip shows the Vietnam calendar day of deletedAt, not the UTC day', async () => {
    const base = api.getMockImplementation()!;
    api.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/customers?') && url.includes('deleted=true')) return list([cust(8, { name: 'Khách xóa muộn', deletedAt: '2025-01-19T18:30:00.000Z' })], 1);
      return base(url, init);
    });
    await page();
    fireEvent.change(screen.getByLabelText('Hiển thị:'), { target: { value: 'deleted' } });
    expect(await screen.findByText('Khách xóa muộn', { selector: 'b' })).toBeTruthy();
    expect(screen.getByText('Đã xóa 20/01/2025')).toBeTruthy();
  });

  it('empty "Đã xóa" view does not point at the hidden add button', async () => {
    const base = api.getMockImplementation()!;
    api.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/customers?') && url.includes('deleted=true')) return list([], 0);
      return base(url, init);
    });
    await page();
    fireEvent.change(screen.getByLabelText('Hiển thị:'), { target: { value: 'deleted' } });
    expect(await screen.findByText('Không có khách hàng nào đã xóa.')).toBeTruthy();
    expect(screen.queryByText(/Bấm “Thêm khách hàng”/)).toBeNull();
  });

  it('restore rejected by the API shows its message', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const base = api.getMockImplementation()!;
    api.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/customers?') && url.includes('deleted=true')) return list([cust(7, { name: 'Khách đã xóa' })], 1);
      if (url === '/customers/7/restore') throw new (await import('@/lib/api/client')).HttpError(409, 'Khách hàng chưa bị xóa');
      return base(url, init);
    });
    await page();
    fireEvent.change(screen.getByLabelText('Hiển thị:'), { target: { value: 'deleted' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Khôi phục Khách đã xóa' }));
    expect(await screen.findByText('Khách hàng chưa bị xóa')).toBeTruthy();
    expect(screen.getByText('Không khôi phục được khách hàng')).toBeTruthy();
  });

  it('edit PATCHes and refetches the list', async () => {
    const base = api.getMockImplementation()!;
    api.mockImplementation(async (url: string, init?: RequestInit) => (init?.method === 'PATCH' ? cust(1, { name: 'Đổi tên' }) : base(url, init)));
    await page();
    const before = urls().filter((u) => u.startsWith('/customers?')).length;
    fireEvent.click(screen.getByRole('button', { name: 'Sửa Khách 1' }));
    fireEvent.change(await screen.findByLabelText(/^Tên khách hàng/, { selector: 'input#cf-name' }), { target: { value: 'Đổi tên' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu khách hàng' }));
    await waitFor(() => expect(api.mock.calls.some((c) => c[0] === '/customers/1' && c[1]?.method === 'PATCH')).toBe(true));
    await waitFor(() => expect(urls().filter((u) => u.startsWith('/customers?')).length).toBeGreaterThan(before));
  });

  it('form limits follow the API DTO (maxLength + messages)', async () => {
    await page();
    fireEvent.click(screen.getByRole('button', { name: /Thêm khách hàng/ }));
    const sal = (await screen.findByLabelText('Xưng hô')) as HTMLInputElement;
    expect(sal.maxLength).toBe(30);
    expect((document.querySelector('input#cf-name') as HTMLInputElement).maxLength).toBe(200);
    fireEvent.change(document.querySelector('input#cf-name')!, { target: { value: 'A' } });
    fireEvent.change(sal, { target: { value: 'x'.repeat(31) } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu khách hàng' }));
    expect(await screen.findByText('Xưng hô tối đa 30 ký tự')).toBeTruthy();
    expect(api.mock.calls.some((c) => c[0] === '/customers')).toBe(false);
  });
});
