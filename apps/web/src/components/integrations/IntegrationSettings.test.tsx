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

describe('SolaX sign-in outcome copy', () => {
  it.each([
    ['oauth_completed', /đã hoàn tất ủy quyền OAuth/],
    ['connection_busy', /đang đồng bộ dữ liệu/],
    ['oauth_disabled', /đang tắt cho tổ chức demo/],
    ['something_new', /Không thể hoàn tất ủy quyền SolaX/],
  ])('shows Vietnamese copy for reason %s', (reason, re) => {
    window.history.replaceState(null, '', `/settings?solax=error&reason=${reason}`);
    render(<IntegrationSettings />);
    expect(screen.getByRole('alert').textContent).toMatch(re);
    window.history.replaceState(null, '', '/settings');
  });
  it('covers every reason the API can emit', async () => {
    const { SOLAX_REASON_COPY } = await import('./solax-reasons');
    expect(Object.keys(SOLAX_REASON_COPY).sort()).toEqual(['connection_busy', 'connection_unavailable', 'denied', 'exchange_failed', 'invalid_request', 'invalid_state', 'oauth_completed', 'oauth_disabled', 'unavailable']);
  });
});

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
