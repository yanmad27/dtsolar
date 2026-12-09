// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const createAsync = vi.fn().mockResolvedValue({});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
const q = <T,>(data: T) => ({ data, isPending: false });
vi.mock('@/lib/api/hooks', () => ({
  useConnectors: () => q([{ vendor: 'huawei_fusionsolar', label: 'Huawei FusionSolar', optionLabel: 'Huawei (FusionSolar)', infoText: 'info', configFields: [] }]),
  useTestConnector: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateSite: () => ({ mutateAsync: createAsync, isPending: false }),
  useSaveSiteDraft: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCustomers: () => q({ items: [{ id: '1', name: 'Công ty CP Năng Lượng Long An' }] }),
  useOrgNow: () => ({ now: new Date('2025-01-20T05:45:00Z'), ready: true }),
}));
vi.mock('@/core', async (orig) => ({ ...(await orig<typeof import('@/core')>()), usePermission: () => true, useToast: () => ({ toast: vi.fn() }), LocationMap: () => <div /> }));
import { SiteForm } from './SiteForm';

afterEach(() => { cleanup(); createAsync.mockClear(); });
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
});
