// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { CreateTicketModal } from './CreateTicketModal';
import { TechnicianModal } from './TechnicianModal';

const siteCalls: Array<{ q?: string }> = [];
const alertCalls: Array<{ siteId?: string }> = [];
const ALL = Array.from({ length: 158 }, (_, i) => ({ id: String(i + 1), name: `Site ${i + 1}` }));
let sitesPlaceholder = false;
let alertsState: (siteId?: string) => { data?: { items: unknown[]; total: number }; isSuccess: boolean; isPlaceholderData: boolean } = () => ({ data: { items: [], total: 0 }, isSuccess: true, isPlaceholderData: false });
let techPending = false;
const alert = (id: string, siteId: string) => ({ id, siteId, title: `Alert ${id}`, siteName: `Site ${siteId}`, severity: 'cao' });
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: { id: '1', role: 'OWNER', permissions: ['tickets:write', 'technicians:write'] } }) }));
vi.mock('@/lib/api/hooks', () => ({
  useSites: (f: { q?: string }) => { siteCalls.push(f); const items = ALL.filter((s) => !f.q || s.name.includes(f.q)).slice(0, 20); return { data: { items }, isSuccess: true, isError: false, isPlaceholderData: sitesPlaceholder, refetch: vi.fn() }; },
  useAlerts: (f: { siteId?: string }) => { alertCalls.push(f); return alertsState(f.siteId); },
  useTechnicians: () => ({ data: [] }),
  useCreateTicket: () => ({ mutate: vi.fn(), isPending: false, reset: vi.fn() }),
  useCreateTechnician: () => ({ mutate: vi.fn(), isPending: techPending, reset: vi.fn() }),
}));
afterEach(() => { cleanup(); siteCalls.length = 0; alertCalls.length = 0; techPending = false; sitesPlaceholder = false; alertsState = () => ({ data: { items: [], total: 0 }, isSuccess: true, isPlaceholderData: false }); });

const openPicker = () => fireEvent.click(screen.getByRole('button', { name: /Công trình/ }));
const search = (v: string) => fireEvent.change(screen.getByRole('combobox', { name: 'Tìm công trình' }), { target: { value: v } });
const pickSite = async (name: string) => { openPicker(); search(name); fireEvent.mouseDown(await screen.findByRole('option', { name })); };
const alertSelect = () => screen.getByLabelText(/Cảnh báo liên quan/) as HTMLSelectElement;

describe('create ticket modal pickers', () => {
  it('reaches a site beyond the first page via server-side search and then filters alerts by that site', async () => {
    render(<CreateTicketModal open onClose={vi.fn()} onCreated={vi.fn()} />);
    expect(alertCalls.at(-1)?.siteId).toBeUndefined();
    await pickSite('Site 157');
    await waitFor(() => expect(alertCalls.at(-1)?.siteId).toBe('157'));
  });

  it('never offers the previous site\'s alerts while the next site loads, and resets the chosen alert', async () => {
    alertsState = (s) => ({ data: { items: [alert('a1', '10')], total: 1 }, isSuccess: true, isPlaceholderData: false, ...(s === '10' ? {} : {}) });
    render(<CreateTicketModal open onClose={vi.fn()} onCreated={vi.fn()} />);
    await pickSite('Site 10');
    await waitFor(() => expect(alertSelect().disabled).toBe(false));
    fireEvent.change(alertSelect(), { target: { value: 'a1' } });
    expect(alertSelect().value).toBe('a1');
    // Switch to site 20 while its alerts are pending: the query still holds site 10's data as a placeholder.
    alertsState = () => ({ data: { items: [alert('a1', '10')], total: 1 }, isSuccess: true, isPlaceholderData: true });
    await pickSite('Site 20');
    await waitFor(() => expect(alertSelect().disabled).toBe(true));
    expect(screen.queryByRole('option', { name: /Alert a1/ })).toBeNull();
    expect(alertSelect().value).toBe('');
    // Once site 20's response arrives only its own alerts are listed (a stray other-site row is filtered out).
    alertsState = () => ({ data: { items: [alert('b1', '20'), alert('a1', '10')], total: 2 }, isSuccess: true, isPlaceholderData: false });
    await pickSite('Site 21'); await pickSite('Site 20');
    await waitFor(() => expect(screen.getByRole('option', { name: /Alert b1/ })).toBeTruthy());
    expect(screen.queryByRole('option', { name: /Alert a1/ })).toBeNull();
  });

  it('hints when more open alerts exist than are listed', async () => {
    alertsState = () => ({ data: { items: [alert('a1', '5')], total: 140 }, isSuccess: true, isPlaceholderData: false });
    render(<CreateTicketModal open onClose={vi.fn()} onCreated={vi.fn()} />);
    await pickSite('Site 5');
    expect(await screen.findByText(/Chỉ hiển thị 1 cảnh báo mở gần nhất/)).toBeTruthy();
  });

  it('Escape in the site search closes only the popup, not the dialog', async () => {
    const onClose = vi.fn();
    render(<CreateTicketModal open onClose={onClose} onCreated={vi.fn()} />);
    openPicker();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Tìm công trình' }), { key: 'Escape' });
    expect(screen.queryByRole('combobox', { name: 'Tìm công trình' })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('does not select a stale option by pointer while results are placeholders (shows a loading row)', () => {
    sitesPlaceholder = true;
    render(<CreateTicketModal open onClose={vi.fn()} onCreated={vi.fn()} />);
    openPicker();
    expect(within(screen.getByRole('listbox', { name: 'Công trình' })).queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('Đang tải...')).toBeTruthy();
    expect(alertCalls.at(-1)?.siteId).toBeUndefined();
  });
});

describe('technician modal while pending', () => {
  it('cannot be dismissed (Esc on the dialog, backdrop, ✕, Hủy) so the one-time password is not lost', () => {
    techPending = true;
    const onClose = vi.fn();
    render(<TechnicianModal open onClose={onClose} onCreated={vi.fn()} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    fireEvent.mouseDown(dialog.parentElement as HTMLElement);
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    expect((screen.getByRole('button', { name: 'Hủy' }) as HTMLButtonElement).disabled).toBe(true);
    expect(onClose).not.toHaveBeenCalled();
  });
});
