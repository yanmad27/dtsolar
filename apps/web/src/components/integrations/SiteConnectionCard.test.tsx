// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const state = { demo: false, allow: false, write: true, connection: null as unknown };
const mutate = vi.fn();
const q = <T,>(data: T) => ({ data, isPending: false, error: null, refetch: vi.fn() });
vi.mock('@/lib/api/hooks', () => ({ useIsDemoOrg: () => state.demo, useAllowRealConnections: () => state.allow }));
vi.mock('@/lib/api/integrations-hooks', () => ({
  useIntegrationBrands: () => q([
    { vendor: 'deye', label: 'Deye Cloud', native: true, note: '', configFields: [{ key: 'region', label: 'Vùng', required: true }], credentialFields: [{ key: 'appId', label: 'App ID', secret: false, required: true }, { key: 'appSecret', label: 'App Secret', secret: true, required: true }] },
    { vendor: 'solax', label: 'SolaX Cloud', native: true, note: '', configFields: [], credentialFields: [] },
    { vendor: 'huawei', label: 'Huawei FusionSolar', native: false, note: '', configFields: [], credentialFields: [] },
  ]),
  useSiteIntegration: () => ({ ...q([]), connection: state.connection }),
  useIntegrationActions: () => ({ mutate, isPending: false }),
}));
vi.mock('@/lib/api/errors', () => ({ toastError: vi.fn() }));
vi.mock('@/core', async (orig) => ({ ...(await orig<object>()), Can: ({ children, fallback = null }: { children: unknown; fallback?: unknown }) => (state.write ? children : fallback), useToast: () => ({ toast: vi.fn() }) }));
const { SiteConnectionCard, formatSyncTime } = await import('./SiteConnectionCard');

const conn = (over: object = {}) => ({ id: '9', siteId: '1', siteName: 'Site 1', vendor: 'deye', mode: 'native', externalPlantId: '1234567', config: { region: 'eu' }, hasCredentials: true, enabled: true, status: 'connected', statusMessage: null, lastAttemptAt: null, lastSuccessAt: '2026-01-02T03:04:00Z', lastSampleAt: null, stale: false, locked: false, ...over });
afterEach(() => { cleanup(); mutate.mockReset(); Object.assign(state, { demo: false, allow: false, write: true, connection: null }); });

describe('SiteConnectionCard states', () => {
  it('none: shows the form; bridge-only brands are labelled as not natively supported; save disabled until a plant id', () => {
    render(<SiteConnectionCard siteId="1" />);
    expect(screen.getByText('Huawei FusionSolar — chưa hỗ trợ kết nối trực tiếp')).toBeTruthy();
    expect(screen.getByText('Deye Cloud')).toBeTruthy();
    expect((screen.getByLabelText(/App Secret/) as HTMLInputElement).type).toBe('password');
    expect((screen.getByLabelText(/App Secret/) as HTMLInputElement).autocomplete).toBe('new-password');
    const save = screen.getByRole('button', { name: 'Lưu kết nối' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Mã trạm/), { target: { value: '1234567' } });
    expect(save.disabled).toBe(false);
  });

  it('connected: vendor, status, times as dd/MM/yyyy HH:mm, "Đã lưu" and all actions', () => {
    state.connection = conn();
    render(<SiteConnectionCard siteId="1" />);
    expect(screen.getByText('Đã nhận dữ liệu')).toBeTruthy();
    expect(screen.getByText(/Deye Cloud · API trực tiếp · Mã trạm: 1234567/)).toBeTruthy();
    expect(screen.getByText(/02\/01\/2026 10:04/)).toBeTruthy();
    expect(screen.getByText('Thông tin xác thực: Đã lưu')).toBeTruthy();
    for (const n of ['Đồng bộ ngay', 'Tạm dừng', 'Sửa cấu hình / xác thực']) expect(screen.getByRole('button', { name: n })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Xem giám sát' }).getAttribute('href')).toBe('/sites/1/monitoring');
  });

  it('connected shows the connection vendor, not the form default', () => {
    state.connection = conn({ vendor: 'solax' });
    render(<SiteConnectionCard siteId="1" />);
    expect(screen.getByText(/SolaX Cloud · API trực tiếp/)).toBeTruthy();
  });

  it('paused offers resume and disables sync', () => {
    state.connection = conn({ enabled: false, status: 'paused' });
    render(<SiteConnectionCard siteId="1" />);
    expect(screen.getByRole('button', { name: 'Bật kết nối' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Đồng bộ ngay' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('error: shows the safe status message', () => {
    state.connection = conn({ status: 'error', statusMessage: 'Không đăng nhập được vào hệ thống hãng.' });
    render(<SiteConnectionCard siteId="1" />);
    expect(screen.getByText('Lỗi kết nối')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Không đăng nhập được');
  });

  it('locked (flagged demo): lock badge, no edit/pause, sync kept', () => {
    state.demo = true; state.allow = true; state.connection = conn({ locked: true });
    render(<SiteConnectionCard siteId="1" />);
    expect(screen.getByText('Đã khóa · dữ liệu thật')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sửa cấu hình / xác thực' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tạm dừng' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Đồng bộ ngay' })).toBeTruthy();
  });

  it('demo org without the allowance cannot save', () => {
    state.demo = true;
    render(<SiteConnectionCard siteId="1" />);
    fireEvent.change(screen.getByLabelText(/Mã trạm/), { target: { value: '1' } });
    expect((screen.getByRole('button', { name: 'Lưu kết nối' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/hãy dùng tổ chức riêng/)).toBeTruthy();
  });

  it('read-only (no sites:write): status only, no form or actions', () => {
    state.write = false; state.connection = conn();
    render(<SiteConnectionCard siteId="1" />);
    expect(screen.getByText('Đã nhận dữ liệu')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    cleanup(); state.connection = null;
    render(<SiteConnectionCard siteId="1" />);
    expect(screen.queryByRole('button', { name: 'Lưu kết nối' })).toBeNull();
    expect(screen.getByText('Công trình chưa có kết nối dữ liệu thật.')).toBeTruthy();
  });

  it('edit mode: secret inputs are blank password fields, never the saved value', () => {
    state.connection = conn();
    render(<SiteConnectionCard siteId="1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sửa cấu hình / xác thực' }));
    const secret = screen.getByLabelText(/App Secret/) as HTMLInputElement;
    expect(secret.type).toBe('password'); expect(secret.value).toBe(''); expect(secret.autocomplete).toBe('new-password');
    expect((screen.getByLabelText(/App ID/) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/Mã trạm/) as HTMLInputElement).value).toBe('1234567');
    expect((screen.getByRole('button', { name: 'Thay thông tin xác thực' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('formatSyncTime', () => {
  it('formats in Vietnam time and handles empty', () => {
    expect(formatSyncTime('2026-01-02T20:30:00Z')).toBe('03/01/2026 03:30');
    expect(formatSyncTime(null)).toBe('Chưa có');
  });
});
