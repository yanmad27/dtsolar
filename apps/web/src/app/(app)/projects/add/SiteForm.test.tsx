// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const createAsync = vi.fn().mockResolvedValue({});
const draftAsync = vi.fn().mockResolvedValue({});
let custState: { isError?: boolean; stale?: boolean } = {};
const refetch = vi.fn();
const cache = new Map<string, { items: { id: string; name: string }[] }>();
const dataFor = (qs: string) => { if (!cache.has(qs)) cache.set(qs, { items: qs ? ALL.filter((c) => c.name.includes(qs)) : ALL.slice(0, 1) }); return cache.get(qs)!; };
const ALL = [{ id: '1', name: 'Công ty CP Năng Lượng Long An' }, { id: '150', name: 'Công ty Xa Lắm 150' }, { id: '151', name: 'Công ty Xa Lắm 151' }];
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
const q = <T,>(data: T) => ({ data, isPending: false });
vi.mock('@/lib/api/hooks', () => ({
  useConnectors: () => q([{ vendor: 'huawei_fusionsolar', label: 'Huawei FusionSolar', optionLabel: 'Huawei (FusionSolar)', infoText: 'info', configFields: [] }]),
  useTestConnector: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateSite: () => ({ mutateAsync: createAsync, isPending: false }),
  useSaveSiteDraft: () => ({ mutateAsync: draftAsync, isPending: false }),
  useCustomers: (f: { q?: string }) => ({ data: dataFor(f.q ?? ''), isPending: false, isSuccess: !custState.isError, isError: !!custState.isError, isPlaceholderData: !!custState.stale, refetch }),
  useOrgNow: () => ({ now: new Date('2025-01-20T05:45:00Z'), ready: true }),
}));
vi.mock('@/core', async (orig) => ({ ...(await orig<typeof import('@/core')>()), usePermission: () => true, useToast: () => ({ toast: vi.fn() }), LocationMap: () => <div /> }));
import { SiteForm } from './SiteForm';

afterEach(() => { vi.useRealTimers(); custState = {}; refetch.mockClear(); cleanup(); createAsync.mockClear(); draftAsync.mockClear(); });
describe('SiteForm create body', () => {
  it('submits two inverter rows with different vendors', async () => {
    render(<SiteForm />);
    fireEvent.click(screen.getByRole('button', { name: /Tùy chọn nâng cao/ }));
    fireEvent.click(screen.getByRole('button', { name: /Thêm inverter/ }));
    fireEvent.click(screen.getByRole('button', { name: /Thêm inverter/ }));
    const selects = screen.getAllByLabelText(/^Hãng inverter \d/);
    fireEvent.change(selects[1], { target: { value: 'growatt' } });
    const serials = screen.getAllByLabelText(/^Số serial/);
    fireEvent.change(serials[0], { target: { value: 'HW-1' } });
    fireEvent.change(serials[1], { target: { value: 'GW-1' } });
    fireEvent.click(screen.getByRole('button', { name: /Lưu công trình/ }));
    await waitFor(() => expect(createAsync).toHaveBeenCalled());
    const body = createAsync.mock.calls[0][0];
    expect(body.devices.map((d: { vendor: string; serial: string }) => [d.vendor, d.serial])).toEqual([['huawei_fusionsolar', 'HW-1'], ['growatt', 'GW-1']]);
    expect(body).toMatchObject({ customerId: '1', capacityKwp: 1000, inverterCount: 10, notes: expect.stringContaining('SUN2000') });
  });

  it('finds a customer outside the first page by search and submits it', async () => {
    render(<SiteForm />);
    fireEvent.click(document.getElementById('sf-customer') as HTMLElement);
    const box = screen.getByLabelText('Tìm khách hàng');
    fireEvent.change(box, { target: { value: 'Xa Lắm' } });
    fireEvent.mouseDown(await screen.findByRole('option', { name: 'Công ty Xa Lắm 150' }, { timeout: 2000 }));
    fireEvent.click(screen.getByRole('button', { name: /Lưu công trình/ }));
    await waitFor(() => expect(createAsync).toHaveBeenCalled());
    expect(createAsync.mock.calls[0][0].customerId).toBe('150');
  });

  it('blocks full save with an empty commissioning date', async () => {
    render(<SiteForm />);
    fireEvent.change(document.getElementById('sf-date') as HTMLInputElement, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Lưu công trình/ }));
    expect(await screen.findByText(/Ngày vận hành là bắt buộc/)).toBeTruthy();
    expect(createAsync).not.toHaveBeenCalled();
  });

  it('saves a draft with only customer and name, even with an empty date', async () => {
    render(<SiteForm />);
    fireEvent.change(document.getElementById('sf-date') as HTMLInputElement, { target: { value: '' } });
    fireEvent.change(document.getElementById('sf-address') as HTMLInputElement, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: /Lưu nháp/ }));
    await waitFor(() => expect(draftAsync).toHaveBeenCalled());
    const body = draftAsync.mock.calls[0][0];
    expect(body).toMatchObject({ customerId: '1', name: 'NM ĐMT Long An 2' });
    expect(body.address).toBeUndefined();
    expect(body.commissioningDate).toBeUndefined();
    expect(createAsync).not.toHaveBeenCalled();
  });

  it('Enter does nothing while the debounced query is pending, ArrowDown+Enter picks the 2nd result', async () => {
    vi.useFakeTimers(); // CustomerCombobox debounces the query by 250ms; drive it deterministically instead of racing real timers
    render(<SiteForm />);
    fireEvent.click(document.getElementById('sf-customer') as HTMLElement);
    const box = screen.getByLabelText('Tìm khách hàng');
    fireEvent.change(box, { target: { value: 'Xa Lắm' } });
    await act(async () => { await vi.advanceTimersByTimeAsync(249); });
    fireEvent.keyDown(box, { key: 'Enter' }); // debounce not elapsed: results are for the old query
    expect(screen.getByRole('button', { name: /Công ty CP Năng Lượng Long An/ })).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(screen.getByRole('option', { name: 'Công ty Xa Lắm 151' })).toBeTruthy();
    expect(box.getAttribute('aria-activedescendant')).toBeTruthy();
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(screen.getByRole('button', { name: /Xa Lắm 151/ }).textContent).toContain('151');
  });

  it('shows a load error with retry instead of "not found"', () => {
    custState = { isError: true };
    render(<SiteForm />);
    fireEvent.click(document.getElementById('sf-customer') as HTMLElement);
    expect(screen.getByText(/Không tải được danh sách khách hàng/)).toBeTruthy();
    expect(screen.queryByText(/Không tìm thấy khách hàng/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(refetch).toHaveBeenCalled();
  });
});
