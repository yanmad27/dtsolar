// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const state = { demo: false, allow: false, write: true, connection: null as unknown };
const reset = vi.fn();
const mutate = vi.fn((_v: unknown, o?: { onSuccess?: () => void; onError?: (e: Error) => void; onSettled?: () => void }) => { o?.onSuccess?.(); o?.onSettled?.(); });
const q = <T,>(data: T) => ({ data, isPending: false, error: null, refetch: vi.fn() });
vi.mock('@/lib/api/hooks', () => ({ useIsDemoOrg: () => state.demo, useAllowRealConnections: () => state.allow }));
vi.mock('@/lib/api/integrations-hooks', () => ({
  useIntegrationBrands: () => q([
    { vendor: 'deye', label: 'Deye Cloud', native: true, note: '', configFields: [{ key: 'region', label: 'Vùng', required: true }], credentialFields: [{ key: 'appId', label: 'App ID', secret: false, required: true }, { key: 'appSecret', label: 'App Secret', secret: true, required: true }] },
    { vendor: 'solax', label: 'SolaX Cloud', native: true, note: '', configFields: [], credentialFields: [] },
    { vendor: 'huawei_fusionsolar', label: 'Huawei FusionSolar', native: false, note: '', configFields: [], credentialFields: [] },
  ]),
  useSiteIntegration: () => ({ ...q([]), connection: state.connection }),
  useIntegrationActions: () => ({ mutate, reset, isPending: false }),
}));
vi.mock('@/lib/api/errors', () => ({ toastError: vi.fn() }));
vi.mock('@/core', async (orig) => ({ ...(await orig<object>()), Can: ({ children, fallback = null }: { children: unknown; fallback?: unknown }) => (state.write ? children : fallback), useToast: () => ({ toast: vi.fn() }) }));
const { SiteConnectionCard, formatSyncTime } = await import('./SiteConnectionCard');

const conn = (over: object = {}) => ({ id: '9', siteId: '1', siteName: 'Site 1', vendor: 'deye', mode: 'native', externalPlantId: '1234567', config: { region: 'eu' }, hasCredentials: true, enabled: true, status: 'connected', statusMessage: null, lastAttemptAt: null, lastSuccessAt: '2026-01-02T03:04:00Z', lastSampleAt: null, stale: false, locked: false, ...over });
afterEach(() => { cleanup(); mutate.mockClear(); reset.mockClear(); Object.assign(state, { demo: false, allow: false, write: true, connection: null }); });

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

describe('SiteConnectionCard behaviours', () => {
  const typeSecret = () => {
    state.connection = conn();
    render(<SiteConnectionCard siteId="1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Sửa cấu hình / xác thực' }));
    fireEvent.change(screen.getByLabelText(/App Secret/), { target: { value: 'fake-secret-000' } });
    expect((screen.getByLabelText(/App Secret/) as HTMLInputElement).value).toBe('fake-secret-000');
  };
  it('config save and sync keep a typed credential; credential replace clears it', () => {
    typeSecret();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    expect((screen.getByLabelText(/App Secret/) as HTMLInputElement).value).toBe('fake-secret-000');
    fireEvent.click(screen.getByRole('button', { name: 'Đồng bộ ngay' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tạm dừng' }));
    expect(mutate).toHaveBeenCalledTimes(3);
    expect((screen.getByLabelText(/App Secret/) as HTMLInputElement).value).toBe('fake-secret-000');
    fireEvent.change(screen.getByLabelText(/App ID/), { target: { value: 'fake-client-id' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thay thông tin xác thực' }));
    expect((screen.getByLabelText(/App Secret/) as HTMLInputElement).value).toBe('');
  });
  it('resets the mutation (drops plaintext credential variables) after a credentials submit, success or error', () => {
    typeSecret();
    fireEvent.change(screen.getByLabelText(/App ID/), { target: { value: 'fake-client-id' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thay thông tin xác thực' }));
    expect(reset).toHaveBeenCalledTimes(1);
    mutate.mockImplementationOnce((_v, o) => { o?.onError?.(new Error("x")); o?.onSettled?.(); });
    fireEvent.change(screen.getByLabelText(/App Secret/), { target: { value: 'fake-secret-000' } });
    fireEvent.change(screen.getByLabelText(/App ID/), { target: { value: 'fake-client-id' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thay thông tin xác thực' }));
    expect(reset).toHaveBeenCalledTimes(2);
  });
  it('defaults the vendor to the site connector (SolaX) and bridge mode for a brand without an adapter', () => {
    render(<SiteConnectionCard siteId="1" connectorVendor="solax" />);
    expect((screen.getByLabelText(/Hãng inverter/) as HTMLSelectElement).value).toBe('solax');
    expect((screen.getByLabelText(/Cách kết nối/) as HTMLSelectElement).value).toBe('native');
    cleanup();
    render(<SiteConnectionCard siteId="1" connectorVendor="huawei_fusionsolar" />);
    expect((screen.getByLabelText(/Hãng inverter/) as HTMLSelectElement).value).toBe('huawei_fusionsolar');
    const mode = screen.getByLabelText(/Cách kết nối/) as HTMLSelectElement;
    expect(mode.value).toBe('bridge');
    expect([...mode.options].map((o) => o.text)).toEqual(['Bridge gửi dữ liệu chuẩn hóa']);
  });
});

describe('credential field help', () => {
  const FIELDS: Record<string, string[]> = { deye: ['appId', 'appSecret', 'email', 'password', 'companyId'], solis: ['keyId', 'keySecret'], solax: ['clientId', 'clientSecret'] };
  it('every native vendor field has a hint; Solis/SolaX never ask for a login password', async () => {
    const { FIELD_HELP } = await import('./field-help');
    for (const [v, keys] of Object.entries(FIELDS)) {
      expect(Object.keys(FIELD_HELP[v as 'deye'] ?? {}).sort()).toEqual([...keys].sort());
    }
    for (const v of ['solis', 'solax'] as const) for (const t of Object.values(FIELD_HELP[v]!)) { expect(t).not.toMatch(/mật khẩu(?! đăng nhập)/i); expect(t).toMatch(/không phải mật khẩu đăng nhập|Client ID|Key ID/); }
    expect(JSON.stringify(FIELD_HELP)).not.toMatch(/giới hạn|rate|lần\/phút|lần mỗi/i); // no unverified rate-limit claims
  });
  it('renders the hint under the input', () => {
    render(<SiteConnectionCard siteId="1" connectorVendor="deye" />);
    expect(screen.getByText('App ID (từ Deye Developer Portal → Application)')).toBeTruthy();
  });
});

describe('formatSyncTime', () => {
  it('formats in Vietnam time and handles empty', () => {
    expect(formatSyncTime('2026-01-02T20:30:00Z')).toBe('03/01/2026 03:30');
    expect(formatSyncTime(null)).toBe('Chưa có');
  });
});
