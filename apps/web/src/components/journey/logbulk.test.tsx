// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/core';
import { HttpError } from '@/lib/api/client';

const api = vi.fn();
vi.mock('@/lib/api/client', async (orig) => ({ ...(await orig<typeof import('@/lib/api/client')>()), api: (...a: unknown[]) => api(...a) }));
vi.mock('next/navigation', () => ({ useParams: () => ({}), useRouter: () => ({ push: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));
const ALL = ['customers:read', 'sites:read', 'sites:stage_write', 'customers:activity_write'];
let perms = ALL;
vi.mock('@/lib/api/auth', async (orig) => ({ ...(await orig<typeof import('@/lib/api/auth')>()), useAuth: () => ({ user: { id: '5', permissions: perms } }) }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-14T05:00:00.000Z'));
  perms = ALL;
  api.mockImplementation(async () => ({ id: '1' }));
});
afterEach(() => { vi.useRealTimers(); cleanup(); api.mockReset(); });

const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider>{ui}</ToastProvider></QueryClientProvider>);
const body = (url: string) => { const c = api.mock.calls.find((x) => x[0] === url); return c ? JSON.parse((c[1] as RequestInit).body as string) : null; };
const open = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('QuickAdvance — "Ghi vào nhật ký hoạt động"', () => {
  it.each([
    ['tu_van', 'Chuyển sang Khảo sát', 'khao_sat', 'Khảo sát'],
    ['khao_sat', 'Chuyển sang Báo giá', 'gui_bao_gia', 'Gửi báo giá'],
    ['bao_gia', 'Chuyển sang Lắp đặt', 'ky_hop_dong', 'Ký hợp đồng'],
    ['lap_dat', 'Chuyển sang Vận hành', 'ghi_chu', 'Ghi chú'],
  ] as const)('%s: checked by default, sends activity.type=%s with the type label', async (cur, btn, type, label) => {
    const { QuickAdvance } = await import('./QuickAdvance');
    wrap(<QuickAdvance siteId="7" siteName="NM" current={cur} />);
    open(btn);
    const cb = screen.getByLabelText(new RegExp(`Ghi vào nhật ký hoạt động \\(${label}\\)`)) as HTMLInputElement;
    expect(cb.checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(body('/sites/7/stage-transitions')).not.toBeNull());
    expect(body('/sites/7/stage-transitions').activity).toEqual({ type });
    expect(await screen.findByText(/và ghi nhật ký hoạt động/)).toBeTruthy();
  });

  it('unchecked → no activity key, plain toast', async () => {
    const { QuickAdvance } = await import('./QuickAdvance');
    wrap(<QuickAdvance siteId="7" siteName="NM" current="lap_dat" />);
    open('Chuyển sang Vận hành');
    fireEvent.click(screen.getByLabelText(/Ghi vào nhật ký hoạt động/));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(body('/sites/7/stage-transitions')).not.toBeNull());
    expect('activity' in body('/sites/7/stage-transitions')).toBe(false);
    expect(await screen.findByText('Đã chuyển sang giai đoạn Vận hành')).toBeTruthy();
  });

  it('without customers:activity_write the checkbox is hidden and activity is never sent', async () => {
    perms = ['customers:read', 'sites:read', 'sites:stage_write'];
    const { QuickAdvance } = await import('./QuickAdvance');
    wrap(<QuickAdvance siteId="7" siteName="NM" current="lap_dat" />);
    open('Chuyển sang Vận hành');
    expect(screen.queryByLabelText(/Ghi vào nhật ký hoạt động/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(body('/sites/7/stage-transitions')).not.toBeNull());
    expect('activity' in body('/sites/7/stage-transitions')).toBe(false);
  });
});

describe('StageTransitionDialog — checkbox', () => {
  it('maps the chosen target stage and shares the note', async () => {
    const { StageTransitionDialog } = await import('./StageTransitionDialog');
    wrap(<StageTransitionDialog siteId="7" siteName="NM" current="tu_van" defaultStage="bao_gia" onClose={() => {}} />);
    expect(screen.getByLabelText(/Ghi vào nhật ký hoạt động \(Gửi báo giá\)/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Giai đoạn mới/), { target: { value: 'lap_dat' } });
    expect(screen.getByLabelText(/\(Ký hợp đồng\)/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Ghi chú/), { target: { value: 'ok' } });
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển giai đoạn' }));
    await waitFor(() => expect(body('/sites/7/stage-transitions')).not.toBeNull());
    expect(body('/sites/7/stage-transitions')).toMatchObject({ toStage: 'lap_dat', note: 'ok', activity: { type: 'ky_hop_dong' } });
  });
  it('hidden without permission', async () => {
    perms = ['sites:stage_write'];
    const { StageTransitionDialog } = await import('./StageTransitionDialog');
    wrap(<StageTransitionDialog siteId="7" siteName="NM" current="tu_van" defaultStage="khao_sat" onClose={() => {}} />);
    expect(screen.queryByLabelText(/Ghi vào nhật ký/)).toBeNull();
  });
});

describe('SuggestionsList "Xác nhận"', () => {
  const sug = { id: 's1', kind: 'stage', customerId: '3', customerName: 'KH', siteId: '9', siteName: 'S9', currentStage: 'khao_sat', suggestedStage: 'bao_gia', reason: 'Đủ điều kiện', evidence: [], simulated: false };
  it('sends activity with the reason as note by default; unchecking drops it', async () => {
    api.mockImplementation(async (url: string) => (url.startsWith('/journey/suggestions') ? { items: [sug], total: 1 } : { id: '1' }));
    const { SuggestionsList } = await import('./SuggestionsList');
    wrap(<SuggestionsList />);
    await screen.findByTestId('suggestion');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(body('/sites/9/stage-transitions')).not.toBeNull());
    expect(body('/sites/9/stage-transitions')).toMatchObject({ toStage: 'bao_gia', note: 'Đủ điều kiện', activity: { type: 'gui_bao_gia' } });
    api.mockClear();
    fireEvent.click(screen.getByLabelText('+ ghi nhật ký'));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(body('/sites/9/stage-transitions')).not.toBeNull());
    expect('activity' in body('/sites/9/stage-transitions')).toBe(false);
  });
});

describe('BulkStageBar', () => {
  const sites = [{ id: '1', name: 'A', lifecycleStage: 'van_hanh' as const }, { id: '2', name: 'B', lifecycleStage: 'van_hanh' as const }, { id: '3', name: 'C', lifecycleStage: 'lap_dat' as const }];
  it('commonNextStage picks the most common next stage', async () => {
    const { commonNextStage } = await import('./BulkStageBar');
    expect(commonNextStage(sites)).toBe('bao_tri');
    expect(commonNextStage([sites[2]])).toBe('van_hanh');
    expect(commonNextStage([{ id: '9', name: 'Z', lifecycleStage: 'bao_tri' }])).toBe('');
  });
  it('defaults to the common next stage and posts the bulk payload with logActivity', async () => {
    const { BulkStageBar } = await import('./BulkStageBar');
    const done = vi.fn();
    wrap(<BulkStageBar customerId="13" selected={sites.slice(0, 2)} onDone={done} />);
    expect(screen.getByText('Chuyển 2 công trình sang')).toBeTruthy();
    expect((screen.getByLabelText('Giai đoạn') as HTMLSelectElement).value).toBe('bao_tri');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(body('/customers/13/stage-transitions')).not.toBeNull());
    expect(body('/customers/13/stage-transitions')).toEqual({ siteIds: ['1', '2'], toStage: 'bao_tri', enteredAt: '2026-12-14T05:00:00.000Z', logActivity: { type: 'ghi_chu' } });
    await waitFor(() => expect(done).toHaveBeenCalled());
  });
  it('untouched date sends the real current instant; a picked date sends its VN midnight', async () => {
    const { BulkStageBar } = await import('./BulkStageBar');
    wrap(<BulkStageBar customerId="13" selected={sites.slice(0, 2)} onDone={() => {}} />);
    fireEvent.change(screen.getByLabelText(/^Ngày/), { target: { value: '10/12/2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(body('/customers/13/stage-transitions')).not.toBeNull());
    expect(body('/customers/13/stage-transitions').enteredAt).toBe('2026-12-09T17:00:00.000Z');
  });
  it('unchecked log → no logActivity', async () => {
    const { BulkStageBar } = await import('./BulkStageBar');
    wrap(<BulkStageBar customerId="13" selected={sites.slice(0, 2)} onDone={() => {}} />);
    fireEvent.click(screen.getByLabelText(/Ghi nhật ký/));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(body('/customers/13/stage-transitions')).not.toBeNull());
    expect('logActivity' in body('/customers/13/stage-transitions')).toBe(false);
  });
  it('409 lists the failed sites by name, says nothing changed, and keeps the selection', async () => {
    api.mockImplementation(async () => { throw new HttpError(409, 'Một số công trình không chuyển được', ['2: đã ở giai đoạn Bảo trì']); });
    const { BulkStageBar } = await import('./BulkStageBar');
    const done = vi.fn();
    wrap(<BulkStageBar customerId="13" selected={sites.slice(0, 2)} onDone={done} />);
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Không có công trình nào được thay đổi/);
    expect(screen.getByText('B: đã ở giai đoạn Bảo trì')).toBeTruthy();
    expect(done).not.toHaveBeenCalled();
  });
  it('renders nothing without sites:stage_write or with an empty selection', async () => {
    const { BulkStageBar } = await import('./BulkStageBar');
    perms = ['customers:read', 'customers:activity_write'];
    const { container } = wrap(<BulkStageBar customerId="13" selected={sites} onDone={() => {}} />);
    expect(container.textContent).toBe('');
    cleanup(); perms = ALL;
    expect(wrap(<BulkStageBar customerId="13" selected={[]} onDone={() => {}} />).container.textContent).toBe('');
  });
  it('hard cap: over BULK_STAGE_MAX_SITES disables Xác nhận and never calls the API', async () => {
    const { BulkStageBar } = await import('./BulkStageBar');
    const many = Array.from({ length: 51 }, (_, i) => ({ id: String(i + 1), name: `S${i}`, lifecycleStage: 'van_hanh' as const }));
    wrap(<BulkStageBar customerId="13" selected={many} onDone={() => {}} />);
    expect((screen.getByRole('button', { name: 'Xác nhận' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/tối đa 50 công trình/)).toBeTruthy();
    expect(api).not.toHaveBeenCalled();
  });
});

describe('review follow-ups', () => {
  it('SiteActivityCard renders nothing without customers:read and activity_write', async () => {
    perms = ['sites:read'];
    const { SiteActivityCard } = await import('./SiteActivityCard');
    const { container } = wrap(<SiteActivityCard customerId="1" siteId="2" />);
    expect(container.textContent).toBe('');
    cleanup(); perms = ['customers:activity_write'];
    wrap(<SiteActivityCard customerId="1" siteId="2" />);
    expect(screen.getByText('Hoạt động')).toBeTruthy();
  });
  it('JourneySection shows the customer-level hint with several sites and no filter', async () => {
    const st = (n: string) => ({ id: n, name: `S${n}`, code: null, lifecycleStage: 'van_hanh', stageDates: {}, isDraft: false, projectPath: `/projects/${n}` });
    api.mockImplementation(async () => ({ sites: [st('1'), st('2')], events: [], truncated: false }));
    const { JourneySection } = await import('./JourneySection');
    wrap(<JourneySection customerId="3" />);
    expect((await screen.findByTestId('quick-activity-scope')).textContent).toMatch(/cấp khách hàng \(không gắn công trình\)/);
    fireEvent.change(screen.getByLabelText('Công trình'), { target: { value: '2' } });
    expect(screen.getByTestId('quick-activity-scope').textContent).toBe('Áp dụng cho công trình: S2');
  });
});

describe('customer detail bulk selection', () => {
  const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), name: `S${i + 1}`, capacityKwp: 100, connectorVendor: null, status: 'active', lifecycleStage: 'van_hanh' }));
  const setup = (n: number, bulkError?: boolean) => api.mockImplementation(async (url: string) => {
    if (url === '/customers/3') return { id: '3', code: 'KH', name: 'KH', status: 'active', type: 'doanh_nghiep', sites: { total: n, capacityMwp: 1, items: mk(n) } };
    if (url.startsWith('/customers/3/stage-transitions') && bulkError) throw new HttpError(409, 'x', ['1: đã ở giai đoạn này']);
    if (url === '/customers/3/journey') return { sites: [], events: [], truncated: false };
    return { items: [], total: 0 };
  });
  const page = async () => { vi.doMock('next/navigation', () => ({ useParams: () => ({ id: '3' }), useRouter: () => ({ push: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() })); const m = await import('../../app/(app)/customers/[id]/page'); wrap(<m.default />); };
  it('clearing the selection after a 409 resets the stage and error', async () => {
    setup(3, true); await page();
    fireEvent.click(await screen.findByLabelText('Chọn S1'));
    fireEvent.click(screen.getByLabelText('Chọn S2'));
    fireEvent.change(screen.getByLabelText('Giai đoạn'), { target: { value: 'khao_sat' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await screen.findByText(/Không có công trình nào được thay đổi/);
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ chọn' }));
    expect(screen.queryByTestId('bulk-stage-bar')).toBeNull();
    fireEvent.click(screen.getByLabelText('Chọn S1'));
    fireEvent.click(screen.getByLabelText('Chọn S2'));
    expect(screen.queryByText(/Không có công trình nào được thay đổi/)).toBeNull();
    expect((screen.getByLabelText('Giai đoạn') as HTMLSelectElement).value).toBe('bao_tri');
  });
  it('N > 50: shows the cap note and select-all is indeterminate when partial', async () => {
    setup(51); await page();
    fireEvent.click(await screen.findByLabelText('Chọn S1'));
    expect(screen.getByText('Chỉ chọn tối đa 50 công trình mỗi lần.')).toBeTruthy();
    expect((screen.getByLabelText('Chọn tất cả công trình') as HTMLInputElement).indeterminate).toBe(true);
    fireEvent.click(screen.getByLabelText('Chọn tất cả công trình'));
    expect((screen.getByLabelText('Chọn tất cả công trình') as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('Chuyển 50 công trình sang')).toBeTruthy();
  });
});
