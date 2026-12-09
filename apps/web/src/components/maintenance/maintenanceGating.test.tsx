// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { TicketDto, UserDto } from '@dt/shared';
import { canManageTickets, canWorkOnTicket } from './ticketPermissions';
import { CHECKLIST_TEMPLATE, EMPTY_FORM, toCreateInput, validateCreate } from './ticketForm';
import { TicketActions } from './TicketActions';

const W = ['tickets:read', 'tickets:write'];
const mu = (id: string, role: string, permissions: string[]) => ({ id, role, permissions }) as unknown as UserDto;
const users = {
  admin: mu('1', 'OWNER', W), manager: mu('2', 'MANAGER', W), techMine: mu('7', 'TECHNICIAN', W), techOther: mu('8', 'TECHNICIAN', W), viewer: mu('9', 'VIEWER', ['tickets:read']),
};
type U = UserDto;
const ticket = (status = 'dang_xu_ly') => ({ id: '5', code: 'BT-1', status, assignee: { id: '7', fullName: 'KTV', email: 'k@x' } }) as unknown as TicketDto;

let current: U = users.admin;
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: current }) }));
vi.mock('@/lib/api/hooks', () => ({ useTechnicians: () => ({ data: [] }), useUpdateTicketById: () => ({ mutate: vi.fn() }), useChangeTicketStatusById: () => ({ mutate: vi.fn() }) }));
afterEach(cleanup);

const menuLabels = (u: U, t = ticket()) => {
  current = u;
  render(<TicketActions ticket={t} onOpen={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Thao tác phiếu/ }));
  const labels = screen.getAllByRole('menuitem').map((i) => i.textContent?.trim());
  cleanup();
  return labels;
};

describe('role gating', () => {
  it('create / reassign: write permission and not a technician', () => {
    expect(canManageTickets(users.admin)).toBe(true);
    expect(canManageTickets(users.manager)).toBe(true);
    expect(canManageTickets(users.techMine)).toBe(false);
    expect(canManageTickets(users.viewer)).toBe(false);
  });
  it('status/notes: technician only on tickets assigned to them; viewer never', () => {
    const t = ticket();
    expect(canWorkOnTicket(users.admin, t)).toBe(true);
    expect(canWorkOnTicket(users.techMine, t)).toBe(true);
    expect(canWorkOnTicket(users.techOther, t)).toBe(false);
    expect(canWorkOnTicket(users.viewer, t)).toBe(false);
  });
  it('kebab shows write actions per role', () => {
    expect(menuLabels(users.admin)).toEqual(['Xem chi tiết', 'Đổi người phụ trách', 'Cập nhật trạng thái']);
    expect(menuLabels(users.techMine)).toEqual(['Xem chi tiết', 'Cập nhật trạng thái']);
    expect(menuLabels(users.techOther)).toEqual(['Xem chi tiết']);
    expect(menuLabels(users.viewer)).toEqual(['Xem chi tiết']);
    expect(menuLabels(users.admin, ticket('hoan_thanh'))).toEqual(['Xem chi tiết']);
  });
});

describe('create form logic', () => {
  it('needs a site or alert, and a title without an alert; a valid calendar due date (past allowed)', () => {
    expect(validateCreate(EMPTY_FORM)).toEqual({ siteId: 'Vui lòng chọn công trình', title: 'Vui lòng nhập tiêu đề phiếu' });
    expect(validateCreate({ ...EMPTY_FORM, alertId: '3' })).toEqual({});
    expect(validateCreate({ ...EMPTY_FORM, siteId: '1', title: 'x', dueDate: '2025-01-19' })).toEqual({}); // past dates are valid (overdue work)
    expect(validateCreate({ ...EMPTY_FORM, siteId: '1', title: 'x', dueDate: '2025-02-31' }).dueDate).toBeTruthy();
  });
  it('builds the body: alert and site sent together, template checklist, empty optionals omitted', () => {
    expect(toCreateInput({ ...EMPTY_FORM, alertId: '3', siteId: '1' })).toMatchObject({ alertId: '3', priority: 'trung_binh' });
    expect(toCreateInput({ ...EMPTY_FORM, alertId: '3', siteId: '1' })).toMatchObject({ siteId: '1' }); // site always sent so the API rejects a mismatch
    const manual = toCreateInput({ ...EMPTY_FORM, siteId: '1', title: ' Sửa ', assigneeId: '7', dueDate: '2025-01-25' });
    expect(manual).toMatchObject({ siteId: '1', title: 'Sửa', assigneeId: '7', dueDate: '2025-01-25' });
    expect(manual.checklist).toHaveLength(CHECKLIST_TEMPLATE.length);
    expect(toCreateInput({ ...EMPTY_FORM, siteId: '1', title: 'a', useTemplate: false })).not.toHaveProperty('checklist');
  });
});
