// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TicketDetailDto } from '@dt/shared';
import { HttpError } from '@/lib/api/client';
import { allowedTransitions, stepperSteps, transitionGuard, ASSIGNEE_REQUIRED, NOTE_REQUIRED } from './ticketDrawerLogic';

const ev = (toStatus: string | null, at: string) => ({ id: at, type: 'status_changed', fromStatus: null, toStatus, assignee: null, actor: null, note: null, at });
const detail = (o: Partial<TicketDetailDto> = {}) => ({
  id: '1', code: 'BT-250116-0043', siteName: 'NM', title: 'T', issue: 'I', priority: 'cao', status: 'dang_xu_ly', dueDate: '2025-01-20', completedAt: null, notes: null,
  assignee: { id: '2', fullName: 'Phạm Quốc Duy', email: 'a@b' }, customer: null, checklist: [{ text: 'A', done: true }],
  events: [ev('moi_tao', '2025-01-16T02:24:00Z'), ev('dang_xu_ly', '2025-01-16T03:15:00Z'), ev('dang_xu_ly', '2025-01-17T03:15:00Z')], ...o,
}) as unknown as TicketDetailDto;

let authUser: { id: string; role: string; permissions: string[] } = { id: '1', role: 'MANAGER', permissions: ['tickets:read', 'tickets:write'] };
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: authUser, status: 'authed' }) }));
const mutate = vi.fn();
const updateMutate = vi.fn();
let current = detail();
let ticketState: Record<string, unknown> = {};
let updatePending = false;
vi.mock('@/lib/api/hooks', () => ({
  useTicket: () => ({ data: current, isPending: false, isError: false, refetch: vi.fn(), ...ticketState }),
  useUpdateTicket: () => ({ mutate: updateMutate, isPending: updatePending }),
  useChangeTicketStatus: () => ({ mutate, isPending: false }),
}));
vi.mock('@/core', async (orig) => ({ ...(await orig<typeof import('@/core')>()), AttachmentList: () => null }));
afterEach(() => { cleanup(); mutate.mockReset(); updateMutate.mockReset(); ticketState = {}; updatePending = false; });

describe('ticket drawer site link', () => {
  it('links the site to the project hub', async () => {
    current = detail({ siteId: '1' } as Partial<TicketDetailDto>);
    const D = (await import('./TicketDrawer')).TicketDrawer; render(<D ticketId="1" today="2025-01-20" onClose={vi.fn()} />);
    expect((screen.getByRole('link', { name: 'NM' }) as HTMLAnchorElement).getAttribute('href')).toBe('/projects/1');
    expect((screen.getByRole('link', { name: 'Xem giám sát' }) as HTMLAnchorElement).getAttribute('href')).toBe('/sites/1/monitoring');
  });
  it('shows plain text and no monitoring link without a siteId', async () => {
    current = detail({ siteId: null } as unknown as Partial<TicketDetailDto>);
    const D = (await import('./TicketDrawer')).TicketDrawer; render(<D ticketId="1" today="2025-01-20" onClose={vi.fn()} />);
    expect(screen.queryByRole('link', { name: 'Xem giám sát' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'NM' })).toBeNull();
  });
});

describe('ticket drawer logic', () => {
  it('stepper uses the first event per status, dd/MM HH:mm in VN time, "—" when none', () => {
    const s = stepperSteps(detail());
    expect(s.map((x) => [x.label, x.state, x.at])).toEqual([['Mới tạo', 'done', '16/01 09:24'], ['Đang xử lý', 'current', '16/01 10:15'], ['Chờ xác nhận', 'todo', null], ['Hoàn thành', 'todo', null]]);
  });
  it('lists only valid transitions', () => {
    expect(allowedTransitions('cho_khach_xac_nhan')).toEqual(['hoan_thanh', 'dang_xu_ly']);
    expect(allowedTransitions('hoan_thanh')).toEqual([]);
  });
  it('guards assignee and note', () => {
    expect(transitionGuard({ status: 'moi_tao', assignee: null }, 'dang_xu_ly')?.message).toBe(ASSIGNEE_REQUIRED);
    expect(transitionGuard({ status: 'cho_khach_xac_nhan', assignee: detail().assignee }, 'dang_xu_ly')?.message).toBe(NOTE_REQUIRED);
    expect(transitionGuard({ status: 'dang_xu_ly', assignee: null }, 'cho_khach_xac_nhan')).toBeNull();
  });
});

describe('TicketDrawer', () => {
  const load = async () => (await import('./TicketDrawer')).TicketDrawer;
  it('blocks dang_xu_ly without an assignee, without calling the API', async () => {
    current = detail({ status: 'moi_tao', assignee: null });
    const D = await load(); render(<D ticketId="1" today="2025-01-20" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cập nhật trạng thái' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Đang xử lý/ }));
    expect((await screen.findByRole('alert')).textContent).toContain(ASSIGNEE_REQUIRED);
    expect(mutate).not.toHaveBeenCalled();
  });
  it('asks for a note when sending back from cho_khach_xac_nhan', async () => {
    current = detail({ status: 'cho_khach_xac_nhan' });
    const D = await load(); render(<D ticketId="1" today="2025-01-20" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cập nhật trạng thái' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Đang xử lý/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Xác nhận/ }));
    expect(await screen.findByText(NOTE_REQUIRED, { selector: '[role="alert"], p' })).toBeTruthy();
    expect(mutate).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(new RegExp(NOTE_REQUIRED)), { target: { value: 'Khách chưa đồng ý' } });
    fireEvent.click(screen.getByRole('button', { name: /Xác nhận/ }));
    expect(mutate.mock.calls[0][0]).toEqual({ status: 'dang_xu_ly', note: 'Khách chưa đồng ý' });
  });
  it('shows the Vietnamese 409 message', async () => {
    current = detail();
    mutate.mockImplementation((_v, o) => o.onError(new Error('Không thể chuyển phiếu từ "Đang xử lý" sang "Hoàn thành"')));
    const D = await load(); render(<D ticketId="1" today="2025-01-20" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cập nhật trạng thái' }));
    expect(mutate).not.toHaveBeenCalled(); // the main click only opens the menu
    fireEvent.click(await screen.findByRole('menuitem', { name: /Chờ khách xác nhận/ }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Không thể chuyển phiếu'));
  });

  it('C1: a note saved while newer text was typed does not erase the newer draft', async () => {
    current = detail({ notes: 'cũ' });
    let done: (() => void) | undefined;
    updateMutate.mockImplementation((_v, o) => { done = o.onSuccess; });
    const D = await load(); render(<D ticketId="1" today="2025-01-20" onClose={vi.fn()} />);
    const box = screen.getByLabelText('Ghi chú') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'A' } });
    fireEvent.blur(box);
    fireEvent.change(box, { target: { value: 'AB' } });
    done?.();
    await waitFor(() => expect((screen.getByLabelText('Ghi chú') as HTMLTextAreaElement).value).toBe('AB'));
  });
  it('C2: checklist toggles are disabled while a save is in flight', async () => {
    current = detail({ checklist: [{ text: 'A', done: false }] });
    updatePending = true;
    const D = await load(); render(<D ticketId="1" today="2025-01-20" onClose={vi.fn()} />);
    expect((screen.getByLabelText('A') as HTMLInputElement).disabled).toBe(true);
  });
  it('C3: loading and error states keep the close button; 404 is terminal', async () => {
    const onClose = vi.fn();
    const D = await load();
    ticketState = { data: undefined, isPending: true };
    const { unmount } = render(<D ticketId="1" today={null} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Đóng chi tiết' }));
    unmount();
    ticketState = { data: undefined, isPending: false, isError: true, error: new HttpError(500, 'Lỗi máy chủ') };
    const e = render(<D ticketId="1" today={null} onClose={onClose} />);
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Đóng chi tiết' }));
    e.unmount();
    ticketState = { data: undefined, isPending: false, isError: true, error: new HttpError(404, 'x') };
    render(<D ticketId="1" today={null} onClose={onClose} />);
    expect(screen.getByText('Không tìm thấy phiếu bảo trì')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Thử lại' })).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('drawer role gating', () => {
  const footer = () => screen.queryByRole('button', { name: /Cập nhật trạng thái/ });
  const load = async () => (await import('./TicketDrawer')).TicketDrawer;
  it('unassigned technician and viewer get no status control and a read-only checklist', async () => {
    const Drawer = await load();
    for (const u of [{ id: '9', role: 'TECHNICIAN', permissions: ['tickets:read', 'tickets:write'] }, { id: '9', role: 'VIEWER', permissions: ['tickets:read'] }]) {
      authUser = u; current = detail();
      render(<Drawer ticketId="1" today="2025-01-20" onClose={vi.fn()} />);
      expect(footer()).toBeNull();
      expect((screen.getByRole('checkbox') as HTMLInputElement).disabled).toBe(true);
      cleanup();
    }
  });
  it('the assigned technician keeps the status control', async () => {
    const Drawer = await load();
    authUser = { id: '2', role: 'TECHNICIAN', permissions: ['tickets:read', 'tickets:write'] }; current = detail();
    render(<Drawer ticketId="1" today="2025-01-20" onClose={vi.fn()} />);
    expect(footer()).not.toBeNull();
    authUser = { id: '1', role: 'MANAGER', permissions: ['tickets:read', 'tickets:write'] };
  });
});

describe('completed ticket lock (#194)', () => {
  it('disables checklist and notes and says why', async () => {
    const Drawer = (await import('./TicketDrawer')).TicketDrawer;
    authUser = { id: '1', role: 'MANAGER', permissions: ['tickets:read', 'tickets:write'] };
    current = detail({ status: 'hoan_thanh' });
    render(<Drawer ticketId="1" today="2025-01-20" onClose={vi.fn()} />);
    expect((screen.getByRole('checkbox') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText('Ghi chú') as HTMLTextAreaElement).readOnly).toBe(true);
    expect(screen.getByText(/Phiếu đã hoàn thành nên bị khóa/)).toBeTruthy();
    current = detail();
  });
});
