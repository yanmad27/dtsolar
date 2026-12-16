// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const state = { demo: true, allow: false, list: [] as unknown[] };
const q = <T,>(data: T) => ({ data, isPending: false, error: null, refetch: vi.fn() });
vi.mock('@/lib/api/hooks', () => ({ useIsDemoOrg: () => state.demo, useAllowRealConnections: () => state.allow, useAllSites: () => q([{ id: '1', name: 'Site 1', isDraft: false }]) }));
vi.mock('@/lib/api/integrations-hooks', () => ({
  useIntegrationBrands: () => q([{ vendor: 'solax', label: 'SolaX Cloud', native: true, note: '', credentialFields: [], configFields: [] }]),
  useIntegrations: () => q(state.list),
  useIntegrationActions: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/lib/api/errors', () => ({ toastError: vi.fn() }));
vi.mock('@/core', async (orig) => ({ ...(await orig<object>()), Can: ({ children }: { children: unknown }) => children, useToast: () => ({ toast: vi.fn() }) }));
const { IntegrationSettings } = await import('./IntegrationSettings');

const conn = (locked: boolean) => ({ id: '9', siteId: '1', siteName: 'Site 1', vendor: 'solax', mode: 'native', externalPlantId: '1', config: {}, hasCredentials: true, enabled: true, status: 'connected', statusMessage: null, lastAttemptAt: null, lastSuccessAt: null, lastSampleAt: null, stale: false, locked });
afterEach(() => { cleanup(); state.demo = true; state.allow = false; state.list = []; });

describe('IntegrationSettings in a demo org', () => {
  it('disables saving without the allowance and names SolaX in the intro', () => {
    render(<IntegrationSettings />);
    expect((screen.getByRole('button', { name: 'Lưu kết nối' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Deye, Solis và SolaX/)).toBeTruthy();
  });

  it('enables the form (site chosen) with the allowance and shows the lock notice', () => {
    state.allow = true;
    render(<IntegrationSettings />);
    expect(screen.queryByText(/hãy dùng tổ chức riêng/)).toBeNull();
    expect(screen.getByText(/đúng một kết nối dữ liệu thật/)).toBeTruthy();
  });

  it('a locked connection hides edit and pause actions but keeps sync', () => {
    state.allow = true; state.list = [conn(true)];
    render(<IntegrationSettings />);
    expect(screen.getByText('Đã khóa · dữ liệu thật')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sửa cấu hình / xác thực' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tạm dừng' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Đồng bộ ngay' })).toBeTruthy();
  });

  it('an unlocked connection keeps all actions', () => {
    state.demo = false; state.list = [conn(false)];
    render(<IntegrationSettings />);
    expect(screen.getByRole('button', { name: 'Sửa cấu hình / xác thực' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tạm dừng' })).toBeTruthy();
  });
});
