// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/core';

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
const dates = (over: Record<string, unknown> = {}) => ({ tu_van: null, khao_sat: null, bao_gia: null, lap_dat: null, van_hanh: null, bao_tri: null, ...over });

describe('QuickAdvance', () => {
  it('advances to the next stage in 2 clicks with today, no note and the default log activity', async () => {
    const { QuickAdvance } = await import('./QuickAdvance');
    wrap(<QuickAdvance siteId="7" siteName="NM" current="lap_dat" stageDates={dates({ lap_dat: { enteredAt: '2026-12-01T00:00:00.000Z', estimated: false } })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang Vận hành' }));
    expect((screen.getByLabelText(/^Ngày chuyển/) as HTMLInputElement).value).toBe('14/12/2026');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/sites/7/stage-transitions', expect.objectContaining({ method: 'POST' })));
    expect(body('/sites/7/stage-transitions')).toEqual({ toStage: 'van_hanh', enteredAt: '2026-12-13T17:00:00.000Z', note: null, activity: { type: 'ghi_chu' } });
    expect(await screen.findByText('Đã chuyển sang giai đoạn Vận hành và ghi nhật ký hoạt động')).toBeTruthy();
  });

  it('a note template fills the note and is sent', async () => {
    const { QuickAdvance } = await import('./QuickAdvance');
    wrap(<QuickAdvance siteId="7" siteName="NM" current="lap_dat" />);
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang Vận hành' }));
    fireEvent.click(screen.getByRole('button', { name: 'Đã nghiệm thu, đưa vào vận hành' }));
    expect((screen.getByLabelText("Ghi chú (tùy chọn)") as HTMLInputElement).value).toBe('Đã nghiệm thu, đưa vào vận hành');
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(body('/sites/7/stage-transitions')?.note).toBe('Đã nghiệm thu, đưa vào vận hành'));
  });

  it('rejects a date before the latest stage entry and does not call the API', async () => {
    const { QuickAdvance } = await import('./QuickAdvance');
    wrap(<QuickAdvance siteId="7" siteName="NM" current="lap_dat" stageDates={dates({ lap_dat: { enteredAt: '2026-12-20T00:00:00.000Z', estimated: false } })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang Vận hành' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/không được trước 20\/12\/2026/);
    expect(api).not.toHaveBeenCalled();
  });

  it('hides the quick button at bao_tri, nothing for drafts or without sites:stage_write', async () => {
    const { QuickAdvance } = await import('./QuickAdvance');
    const { unmount } = wrap(<QuickAdvance siteId="7" siteName="NM" current="bao_tri" />);
    expect(screen.queryByRole('button', { name: /Chuyển sang/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Chuyển giai đoạn' })).toBeTruthy();
    unmount();
    wrap(<QuickAdvance siteId="7" siteName="NM" current="lap_dat" isDraft />);
    expect(screen.queryByRole('button')).toBeNull();
    cleanup();
    perms = ['customers:read'];
    wrap(<QuickAdvance siteId="7" siteName="NM" current="lap_dat" />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('applies buildPayload to the request body', async () => {
    const { QuickAdvance } = await import('./QuickAdvance');
    wrap(<QuickAdvance siteId="7" siteName="NM" current="tu_van" buildPayload={(b) => ({ ...b, note: 'x' })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang Khảo sát' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(body('/sites/7/stage-transitions')).toMatchObject({ toStage: 'khao_sat', note: 'x' }));
  });
});

describe('QuickActivity', () => {
  it('saves the stage-default type with the site in one click', async () => {
    const { QuickActivity } = await import('./QuickActivity');
    wrap(<QuickActivity customerId="9" siteId="7" stage="bao_gia" />);
    expect(screen.getByRole('button', { name: 'Gửi báo giá' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(body('/customers/9/activities')).toEqual({ type: 'gui_bao_gia', occurredAt: '2026-12-13T17:00:00.000Z', siteId: '7', note: null }));
    expect(await screen.findByText('Đã ghi hoạt động: Gửi báo giá')).toBeTruthy();
  });

  it('a chip changes the type; note is sent; form resets after save', async () => {
    const { QuickActivity } = await import('./QuickActivity');
    wrap(<QuickActivity customerId="9" siteId="7" stage="lap_dat" />);
    fireEvent.click(screen.getByRole('button', { name: 'Gặp mặt' }));
    fireEvent.change(screen.getByLabelText('Ghi chú hoạt động'), { target: { value: ' Họp ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() => expect(body('/customers/9/activities')).toMatchObject({ type: 'gap_mat', note: 'Họp', siteId: '7' }));
    await waitFor(() => expect((screen.getByLabelText('Ghi chú hoạt động') as HTMLInputElement).value).toBe(''));
    expect(screen.getByRole('button', { name: 'Ghi chú' }).getAttribute('aria-pressed')).toBe('true'); // back to the lap_dat default
  });

  it('is hidden without customers:activity_write', async () => {
    perms = ['customers:read'];
    const { QuickActivity } = await import('./QuickActivity');
    wrap(<QuickActivity customerId="9" />);
    expect(screen.queryByRole('button', { name: 'Lưu' })).toBeNull();
  });
});

describe('PR #279 follow-ups', () => {
  it('NeedsUpdateBadge keeps the count and puts the partial note in the tooltip', async () => {
    const { NeedsUpdateBadge } = await import('./NeedsUpdateBadge');
    render(<NeedsUpdateBadge count={3} partial />);
    const el = screen.getByTestId('needs-update');
    expect(el.textContent).toBe('3');
    expect(el.getAttribute('title')).toMatch(/giới hạn 100 đề xuất/);
  });

  it('SuggestionsList hideWhenEmpty renders nothing on error', async () => {
    api.mockImplementation(async () => { throw new Error('boom'); });
    const { SuggestionsList } = await import('./SuggestionsList');
    const { container } = wrap(<SuggestionsList hideWhenEmpty />);
    await waitFor(() => expect(api).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe('');
    cleanup();
    wrap(<SuggestionsList />);
    expect(await screen.findByText(/Không tải được danh sách cần cập nhật/)).toBeTruthy();
  });
});

describe('QuickAdvance with a pending one-click advance', () => {
  it('flushes it, posts the stage once and shows no error', async () => {
    const { StageLine } = await import('./StageLine');
    const { QuickAdvance } = await import('./QuickAdvance');
    const d = dates({ lap_dat: { enteredAt: '2026-12-01T00:00:00.000Z', estimated: false } });
    wrap(<><StageLine siteId="7" siteName="NM" lifecycleStage="lap_dat" stageDates={d as never} /><QuickAdvance siteId="7" siteName="NM" current="lap_dat" stageDates={d as never} /></>);
    fireEvent.click(screen.getByRole('button', { name: 'Hoàn thành giai đoạn Vận hành hôm nay' }));
    fireEvent.click(screen.getByRole('button', { name: 'Chuyển sang Vận hành' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(api.mock.calls.filter((c) => c[0] === '/sites/7/stage-transitions')).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(api.mock.calls.filter((c) => c[0] === '/sites/7/stage-transitions')).toHaveLength(1);
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
