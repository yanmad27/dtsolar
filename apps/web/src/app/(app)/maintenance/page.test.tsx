// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { TicketDto, TicketStatus, TicketSummary } from '@dt/shared';
import { cardDate, kpiDelta, rangeDays } from '@/components/maintenance/ticketLogic';

const mk = (id: string, status: TicketStatus, extra: Partial<TicketDto> = {}) => ({
  id, code: `BT-${id}`, siteName: `Site ${id}`, title: 'T', issue: `Sự cố ${id}`, priority: 'cao', status, assignee: { id: '1', fullName: 'Nguyễn Văn Hưng', email: 'a@b' },
  dueDate: '2025-01-22', completedAt: null, updatedAt: '2025-01-20T01:00:00Z', ...extra,
}) as unknown as TicketDto;
const summary = {
  open: 24, inProgress: 12, overdue: 4, completed: 38, previous: { open: 21, inProgress: 11, overdue: 6, completed: 32 },
  byStatus: { moi_tao: 6, dang_xu_ly: 12, cho_khach_xac_nhan: 4, hoan_thanh: 38 },
} as unknown as TicketSummary;

let search = '';
let summaryState: { data?: TicketSummary; isPending: boolean; isError: boolean } = { data: summary, isPending: false, isError: false };
const refetchSummary = vi.fn();
const replace = vi.fn();
let clock: { now: Date | null; ready: boolean; error: boolean; refetch: () => void } = { now: new Date('2025-01-20T05:45:00Z'), ready: true, error: false, refetch: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }), useSearchParams: () => new URLSearchParams(search) }));
const fetchNext = vi.fn<(status: string) => Promise<void>>(() => Promise.resolve());
const columnCalls: Array<[string, unknown]> = [];
const listCalls: unknown[] = [];
const summaryCalls: unknown[] = [];
const authUser: { id: string; role: string; permissions: string[] } = { id: '1', role: 'MANAGER', permissions: ['tickets:read', 'tickets:write'] };
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: authUser, status: 'authed' }) }));
vi.mock('./TicketDrawer', () => ({ TicketDrawer: ({ ticketId, onClose }: { ticketId: string; onClose: () => void }) => <aside aria-label="Chi tiết">drawer {ticketId}<button onClick={onClose}>Đóng chi tiết</button></aside> }));
vi.mock('@/lib/api/hooks', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/hooks')>()),
  useOrgNow: () => clock,
  useTicketSummary: (f: unknown) => { summaryCalls.push(f); return { ...summaryState, refetch: refetchSummary }; },
  useTicketColumn: (status: TicketStatus, f: unknown) => {
    columnCalls.push([status, f]);
    const pages = [{ items: [mk(`${status}-1`, status), ...(status === 'dang_xu_ly' ? [mk('sel', status)] : [])], total: 9, page: 1, pageSize: 8 }];
    return { data: { pages }, isPending: false, isError: false, hasNextPage: status === 'dang_xu_ly', isFetchingNextPage: false, fetchNextPage: () => fetchNext(status), refetch: vi.fn() };
  },
  useTicketList: (f: unknown) => { listCalls.push(f); return { data: { items: [mk('l1', 'moi_tao')], total: 1, page: 1, pageSize: 10 }, isPending: false, isError: false, refetch: vi.fn() }; },
}));

// Node's own `localStorage` global shadows jsdom's (and throws/undefined without a flag): use an in-memory Storage.
const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear() });
beforeEach(() => { replace.mockClear(); clock = { now: new Date('2025-01-20T05:45:00Z'), ready: true, error: false, refetch: vi.fn() }; search = ''; summaryState = { data: summary, isPending: false, isError: false }; refetchSummary.mockClear(); store.clear(); columnCalls.length = 0; listCalls.length = 0; summaryCalls.length = 0; fetchNext.mockClear(); });
afterEach(cleanup);
const load = async () => (await import('./page')).default;

describe('maintenance page', () => {
  it('sends the 7 VN days ending today as the API range (from inclusive, to exclusive) with the filters', async () => {
    const Page = await load();
    render(<Page />);
    const range = { from: '2025-01-13T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z' };
    expect(summaryCalls.at(-1)).toEqual(range);
    expect(columnCalls.at(-1)?.[1]).toMatchObject({ ...range, pageSize: 8 });
    expect(screen.getByRole('button', { name: /7 ngày qua \(14\/01\/2025 – 20\/01\/2025\)/ })).toBeTruthy();
  });

  it('ticketQuery omits empty values and carries status/sort/page', async () => {
    const { ticketQuery } = await import('@/lib/api/hooks');
    expect(ticketQuery({ from: 'a', to: 'b', pageSize: 8, q: '  ' })).toBe('from=a&to=b&page=1&pageSize=8');
    expect(ticketQuery({ from: 'a', to: 'b', pageSize: 8, page: 2, q: ' inv ', status: 'moi_tao', sort: 'dueDate', order: 'asc' })).toBe('from=a&to=b&page=2&pageSize=8&q=inv&status=moi_tao&sort=dueDate&order=asc');
  });

  it('shows KPI deltas: ▲ green for increases, "Quá hạn" ▼ −2 (−33,3%) inverted to green', async () => {
    const Page = await load();
    render(<Page />);
    const tile = (label: string) => screen.getByText(label).closest('div.rounded-card') as HTMLElement;
    expect(within(tile('Phiếu mở')).getByText('+3 (+14,3%)').closest('span')?.className).toContain('text-brand-700');
    const overdue = within(tile('Quá hạn')).getByText('−2 (−33,3%)').closest('span') as HTMLElement;
    expect(overdue.dataset.delta).toBe('down');
    expect(overdue.className).toContain('text-brand-700');
    expect(within(tile('Hoàn thành tuần này')).getByText('+6 (+18,8%)')).toBeTruthy();
    expect(screen.getAllByText('so với 7 ngày trước')).toHaveLength(4);
  });

  it('keeps the delta red for a non-inverted decrease and omits the percentage when the previous value is 0', () => {
    expect(kpiDelta(0, 3)).toEqual({ deltaAbs: -3, delta: -100 });
    expect(kpiDelta(5, 0)).toEqual({ deltaAbs: 5 });
    expect(rangeDays({ from: '2025-01-14', to: '2025-01-20' })).toBe(7);
  });

  it('takes column counts from byStatus and loads more for the clicked column only', async () => {
    const Page = await load();
    render(<Page />);
    for (const [name, n] of [['Mới tạo', '6'], ['Đang xử lý', '12'], ['Chờ khách xác nhận', '4'], ['Hoàn thành', '38']] as const) {
      const col = screen.getByRole('heading', { name }).closest('section') as HTMLElement;
      expect(within(col).getByText(n)).toBeTruthy();
    }
    const buttons = screen.getAllByRole('button', { name: 'Tải thêm' });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(fetchNext).toHaveBeenCalledTimes(1);
    expect(fetchNext).toHaveBeenCalledWith('dang_xu_ly');
  });

  it('remembers the board/list choice across mounts', async () => {
    const Page = await load();
    const first = render(<Page />);
    expect(screen.getByRole('radio', { name: 'Bảng Kanban' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Danh sách' }));
    expect(localStorage.getItem('maintenance.view')).toBe('list');
    expect(screen.getByRole('table')).toBeTruthy();
    expect(listCalls.at(-1)).toMatchObject({ page: 1, pageSize: 10, sort: 'updatedAt', order: 'desc' });
    first.unmount();
    render(<Page />);
    expect(await screen.findByRole('table')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Danh sách' }).getAttribute('aria-checked')).toBe('true');
  });

  it('highlights the card of ?ticket= and moves the selection on click', async () => {
    search = 'ticket=sel';
    const Page = await load();
    render(<Page />);
    const sel = screen.getByRole('button', { name: 'Mở phiếu BT-sel' });
    expect(sel.getAttribute('aria-current')).toBe('true');
    const other = screen.getByRole('button', { name: 'Mở phiếu BT-moi_tao-1' });
    fireEvent.click(other);
    expect(other.getAttribute('aria-current')).toBe('true');
    expect(sel.getAttribute('aria-current')).toBeNull();
  });

  it('labels the completed tile "tuần này" only for the default 7-day window ending today', async () => {
    const Page = await load();
    const { unmount } = render(<Page />);
    expect(screen.getByText('Hoàn thành tuần này')).toBeTruthy();
    unmount();
    const { fireEvent: fe } = await import('@testing-library/react');
    render(<Page />);
    fe.click(screen.getByRole('button', { name: /7 ngày qua/ }));
    fe.click(await screen.findByText('30 ngày qua'));
    expect(screen.getByText('Hoàn thành trong kỳ')).toBeTruthy();
    expect(screen.queryByText('Hoàn thành tuần này')).toBeNull();
  });

  it('re-selects when ?ticket= changes (A → B), then lets clicks move the selection', async () => {
    search = 'ticket=sel';
    const Page = await load();
    const { rerender } = render(<Page />);
    expect(screen.getByRole('button', { name: 'Mở phiếu BT-sel' }).getAttribute('aria-current')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Mở phiếu BT-moi_tao-1' }));
    search = 'ticket=hoan_thanh-1';
    rerender(<Page />);
    expect(screen.getByRole('button', { name: 'Mở phiếu BT-hoan_thanh-1' }).getAttribute('aria-current')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Mở phiếu BT-sel' }));
    expect(screen.getByRole('button', { name: 'Mở phiếu BT-sel' }).getAttribute('aria-current')).toBe('true');
  });

  it('clears the selection when ?ticket= is removed (back to the bare route), and clicks still work', async () => {
    search = 'ticket=sel';
    const Page = await load();
    const { rerender } = render(<Page />);
    expect(screen.getByRole('button', { name: 'Mở phiếu BT-sel' }).getAttribute('aria-current')).toBe('true');
    search = '';
    rerender(<Page />);
    expect(screen.getByRole('button', { name: 'Mở phiếu BT-sel' }).getAttribute('aria-current')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Mở phiếu BT-moi_tao-1' }));
    expect(screen.getByRole('button', { name: 'Mở phiếu BT-moi_tao-1' }).getAttribute('aria-current')).toBe('true');
  });

  it('shows an error with "Thử lại" instead of zeros when the summary fails', async () => {
    summaryState = { data: undefined, isPending: false, isError: true };
    const Page = await load();
    render(<Page />);
    expect(screen.getByText('Không thể tải số liệu phiếu bảo trì')).toBeTruthy();
    expect(screen.queryByText('Phiếu mở')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(refetchSummary).toHaveBeenCalled();
  });

  it('colours card dates: strictly past or today red, done = completion date', () => {
    expect(cardDate({ status: 'dang_xu_ly', dueDate: '2025-01-19', completedAt: null }, '2025-01-20')).toEqual({ text: '19/01/2025', tone: 'overdue' });
    expect(cardDate({ status: 'dang_xu_ly', dueDate: '2025-01-20', completedAt: null }, '2025-01-20')).toEqual({ text: '20/01/2025 (Hôm nay)', tone: 'today' });
    expect(cardDate({ status: 'dang_xu_ly', dueDate: '2025-01-21', completedAt: null }, '2025-01-20').tone).toBe('normal');
    expect(cardDate({ status: 'hoan_thanh', dueDate: '2025-01-01', completedAt: '2025-01-14T10:00:00Z' }, '2025-01-20')).toEqual({ text: '14/01/2025', tone: 'done' });
  });

  it('closing the drawer removes ?ticket= from the URL', async () => {
    search = 'ticket=sel';
    const Page = await load();
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: 'Đóng chi tiết' }));
    expect(replace).toHaveBeenCalledWith('/maintenance');
    expect(screen.queryByRole('complementary', { name: 'Chi tiết' })).toBeNull();
  });

  it('shows a retryable error when the org clock fails', async () => {
    const refetch = vi.fn();
    clock = { now: null, ready: false, error: true, refetch };
    const Page = await load();
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(refetch).toHaveBeenCalled();
  });
});
