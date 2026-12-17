// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const api = vi.fn();
vi.mock('@/lib/api/client', () => ({ api: (...a: unknown[]) => api(...a), HttpError: class extends Error {} }));
const push = vi.fn();
vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard', useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock('@/core', async (orig) => ({ ...(await orig<object>()), useOrgEvent: vi.fn() }));
const { AppShell } = await import('@/core');
const { GlobalSearch, SEARCH_DEBOUNCE_MS } = await import('./GlobalSearch');
const { useBellSlot } = await import('./NotificationBell');
const { searchHitHref } = await import('./searchHref');
const { useIsDemoOrg } = await import('@/lib/api/hooks');

afterEach(() => { cleanup(); api.mockReset(); push.mockReset(); vi.useRealTimers(); });
const hit = (id: string, over = {}) => ({ id, label: `Hit ${id}`, sublabel: 'sub', href: `/x/${id}`, draft: false, ...over });
const empty = { customers: [], sites: [], devices: [], tickets: [] };

function Harness({ simulated = false }: { simulated?: boolean }) {
  const bell = useBellSlot();
  return <AppShell nav={[]} organizationCode="DTSOLAR" organizationName="Cty" userName="Quản trị" onLogout={() => api('logout')} bell={bell} simulated={simulated}><GlobalSearch /></AppShell>;
}
const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe('searchHitHref', () => {
  it('keeps the API href (customers: /customers/:id); rejects external or protocol-relative hrefs', () => {
    expect(searchHitHref('customers', hit('7', { href: '/customers/7' }))).toBe('/customers/7');
    expect(searchHitHref('sites', hit('3', { href: '/sites/3/monitoring' }))).toBe('/sites/3/monitoring');
    expect(searchHitHref('customers', hit('12', { href: '/customers/12' }))).toBe('/customers/12');
    expect(searchHitHref('sites', hit('3', { href: '/%2F%2Fevil' }))).toBe('/%2F%2Fevil');
    expect(searchHitHref('tickets', hit('3', { href: '/maintenance?ticket=3#x' }))).toBe('/maintenance?ticket=3#x');
    for (const bad of ['//evil.com', 'https://evil.com', 'javascript:alert(1)', '', '/a/..//evil.com', '/./..//evil.com', '/%2e%2e//evil.com', '/\t/evil.com', '/\n/evil.com', '/\\evil.com']) expect(searchHitHref('sites', hit('3', { href: bad }))).toBeNull();
  });
});

describe('GlobalSearch', () => {
  it('waits for the debounce and the 2-char minimum, groups results, tags drafts, Enter navigates', async () => {
    api.mockImplementation(async (path: string) => (path.startsWith('/search') ? { ...empty, customers: [hit('7', { href: '/customers/7' })], sites: [hit('3', { draft: true, href: '/sites/3/monitoring' })] } : null));
    wrap(<Harness />);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const box = screen.getByRole('combobox');
    fireEvent.focusIn(box);
    fireEvent.change(box, { target: { value: 'a' } });
    expect(screen.getByText(/Nhập ít nhất 2 ký tự/)).toBeTruthy();
    fireEvent.change(box, { target: { value: 'ab' } });
    expect(api).not.toHaveBeenCalledWith(expect.stringContaining('/search'));
    await act(async () => { await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS + 10); });
    await waitFor(() => expect(screen.getAllByTestId('search-hit')).toHaveLength(2));
    expect(api).toHaveBeenCalledWith('/search?q=ab');
    expect(screen.getByText('Bản nháp')).toBeTruthy();
    const customers = screen.getByRole('group', { name: 'Khách hàng' });
    const sites = screen.getByRole('group', { name: 'Công trình' });
    expect(within(customers).getAllByRole('option')).toHaveLength(1);
    expect(within(sites).getAllByRole('option')).toHaveLength(1);
    expect(screen.queryByRole('option', { name: 'Khách hàng' })).toBeNull();
    expect(document.querySelector('[role="option"] [aria-hidden="true"]')).toBeNull();
    expect(box.getAttribute('aria-expanded')).toBe('true');
    expect(box.getAttribute('aria-activedescendant')).toBe(screen.getAllByRole('option')[0].id); // top hit highlighted, no arrow
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/customers/7');
  });
  it('shows the empty state and closes on Escape', async () => {
    api.mockResolvedValue(empty);
    wrap(<Harness />);
    const box = screen.getByRole('combobox');
    fireEvent.change(box, { target: { value: 'zzz' } });
    expect(await screen.findByText('Không tìm thấy kết quả phù hợp')).toBeTruthy();
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByText('Không tìm thấy kết quả phù hợp')).toBeNull();
  });
  it('shows a Vietnamese error', async () => {
    api.mockRejectedValue(new Error('x'));
    wrap(<Harness />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzz' } });
    expect(await screen.findByText('Không thể tìm kiếm lúc này. Vui lòng thử lại.')).toBeTruthy();
  });
  it('announces a failed search as an alert, while the empty result stays a polite status', async () => {
    api.mockRejectedValue(new Error('x'));
    wrap(<Harness />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzz' } });
    expect((await screen.findByRole('alert')).textContent).toBe('Không thể tìm kiếm lúc này. Vui lòng thử lại.');
    api.mockResolvedValue(empty);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzzz' } });
    expect((await screen.findByText('Không tìm thấy kết quả phù hợp')).getAttribute('role')).toBe('status');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('GlobalSearch readiness and scrolling', () => {
  it('Enter does nothing while the term changed and results are stale; active option scrolls into view', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    api.mockImplementation(async (path: string) => (path.startsWith('/search') ? { ...empty, sites: [hit('3', { href: '/sites/3/monitoring' }), hit('4')] } : null));
    wrap(<Harness />);
    const box = screen.getByRole('combobox');
    fireEvent.change(box, { target: { value: 'ab' } });
    await waitFor(() => expect(screen.getAllByTestId('search-hit')).toHaveLength(2));
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    await waitFor(() => expect(scroll).toHaveBeenCalledWith({ block: 'nearest' }));
    const options = screen.getAllByRole('option');
    expect(options[1].getAttribute('aria-selected')).toBe('true');
    expect(scroll.mock.contexts.at(-1)).toBe(options[1]);
    fireEvent.change(box, { target: { value: 'cd' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(push).not.toHaveBeenCalled();
  });
});

describe('GlobalSearch ready gate', () => {
  it('keyboard cannot select a stale row while the new term is still debouncing', async () => {
    api.mockImplementation(async (path: string) => (path.startsWith('/search') ? { ...empty, sites: [hit('3', { href: '/sites/3/monitoring' })] } : null));
    wrap(<Harness />);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const box = screen.getByRole('combobox');
    fireEvent.change(box, { target: { value: 'ab' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS + 10); });
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    fireEvent.change(box, { target: { value: 'cd' } }); // debounce for "cd" has not fired
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(push).not.toHaveBeenCalled();
  });
});

describe('bell', () => {
  const feed = { unseenCount: 3, items: [{ id: '9', type: 'x', severity: 'cao', title: 'Sản lượng giảm', siteId: '1', siteName: 'Site A', detectedAt: '', seen: false, href: '/alerts-analysis' }] };
  it('shows the badge, lists items, marks seen then invalidates, and links to all', async () => {
    api.mockImplementation(async (path: string, init?: { method?: string }) => (init?.method === 'POST' ? { id: '9', seen: true, unseenCount: 2 } : feed));
    wrap(<Harness />);
    expect((await screen.findByTestId('bell-badge')).textContent).toBe('3');
    fireEvent.click(screen.getByRole('button', { name: /Thông báo/ }));
    fireEvent.click(await screen.findByText('Sản lượng giảm'));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/alerts/9/seen', { method: 'POST' }));
    expect(push).toHaveBeenCalledWith('/alerts-analysis');
    await waitFor(() => expect(api.mock.calls.filter((c) => c[0] === '/notifications').length).toBeGreaterThan(1));
    fireEvent.click(screen.getByRole('button', { name: /Thông báo/ }));
    fireEvent.click(await screen.findByText('Xem tất cả'));
    expect(push).toHaveBeenLastCalledWith('/alerts-analysis');
  });
});

describe('bell href safety', () => {
  it('does not navigate to an external href', async () => {
    api.mockImplementation(async (_p: string, init?: { method?: string }) => (init?.method === 'POST' ? { id: '9', seen: true, unseenCount: 0 } : { unseenCount: 1, items: [{ id: '9', type: 'x', severity: 'cao', title: 'Xấu', siteId: '1', siteName: null, detectedAt: '', seen: false, href: '//evil.com' }] }));
    wrap(<Harness />);
    await screen.findByTestId('bell-badge');
    fireEvent.click(screen.getByRole('button', { name: /Thông báo/ }));
    fireEvent.click(await screen.findByText('Xấu'));
    expect(push).not.toHaveBeenCalled();
  });
});

describe('tenant dropdown', () => {
  it.each([[true, 1], [false, 0]])('demo marker when simulated=%s', async (sim, n) => {
    api.mockResolvedValue({ unseenCount: 0, items: [] });
    wrap(<Harness simulated={sim} />);
    fireEvent.click(screen.getByRole('button', { name: /DTSOLAR/ }));
    expect(screen.queryAllByText('Dữ liệu mô phỏng')).toHaveLength(n);
    fireEvent.click(screen.getByText('Đăng xuất'));
    expect(api).toHaveBeenCalledWith('logout');
  });
});

describe('useIsDemoOrg', () => {
  function Probe() { return <p>{String(useIsDemoOrg())}</p>; }
  it('is true only when /auth/me has demoNow', async () => {
    api.mockResolvedValue({ demoNow: '2025-01-20T00:00:00.000Z' });
    wrap(<Probe />);
    expect(await screen.findByText('true')).toBeTruthy();
    cleanup();
    api.mockResolvedValue({ demoNow: null });
    wrap(<Probe />);
    await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
    expect(screen.getByText('false')).toBeTruthy();
  });
});
