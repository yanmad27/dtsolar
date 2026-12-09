// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CreateTicketModal } from './CreateTicketModal';
import { TechnicianModal } from './TechnicianModal';

const siteCalls: Array<{ q?: string }> = [];
const alertCalls: Array<{ siteId?: string }> = [];
const ALL = Array.from({ length: 158 }, (_, i) => ({ id: String(i + 1), name: `Site ${i + 1}` }));
let techPending = false;
const techMutate = vi.fn();
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: { id: '1', role: 'OWNER', permissions: ['tickets:write', 'technicians:write'] } }) }));
vi.mock('@/lib/api/hooks', () => ({
  useSites: (f: { q?: string }) => { siteCalls.push(f); const items = ALL.filter((s) => !f.q || s.name.includes(f.q)).slice(0, 20); return { data: { items }, isSuccess: true, isError: false, isPlaceholderData: false, refetch: vi.fn() }; },
  useAlerts: (f: { siteId?: string }) => { alertCalls.push(f); return { data: { items: [] } }; },
  useTechnicians: () => ({ data: [] }),
  useCreateTicket: () => ({ mutate: vi.fn(), isPending: false, reset: vi.fn() }),
  useCreateTechnician: () => ({ mutate: techMutate, isPending: techPending, reset: vi.fn() }),
}));
afterEach(() => { cleanup(); siteCalls.length = 0; alertCalls.length = 0; techPending = false; techMutate.mockReset(); });

describe('create ticket modal pickers', () => {
  it('reaches a site beyond the first page via server-side search and then filters alerts by that site', async () => {
    render(<CreateTicketModal open onClose={vi.fn()} onCreated={vi.fn()} />);
    expect(alertCalls.at(-1)?.siteId).toBeUndefined();
    fireEvent.click(screen.getByRole('button', { name: /Công trình/ }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Tìm công trình' }), { target: { value: 'Site 157' } });
    await waitFor(() => expect(siteCalls.some((c) => c.q === 'Site 157')).toBe(true));
    fireEvent.mouseDown(await screen.findByRole('option', { name: 'Site 157' }));
    await waitFor(() => expect(alertCalls.at(-1)?.siteId).toBe('157'));
  });
});

describe('technician modal while pending', () => {
  it('cannot be dismissed (Esc, backdrop, Hủy) so the one-time password is not lost', () => {
    techPending = true;
    const onClose = vi.fn();
    render(<TechnicianModal open onClose={onClose} onCreated={vi.fn()} />);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    expect((screen.getByRole('button', { name: 'Hủy' }) as HTMLButtonElement).disabled).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });
});
