// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/core';

const api = vi.fn();
vi.mock('@/lib/api/client', async (orig) => ({ ...(await orig<typeof import('@/lib/api/client')>()), api: (...a: unknown[]) => api(...a) }));
vi.mock('next/navigation', () => ({ useParams: () => ({}), useRouter: () => ({ push: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));
let perms = ['sites:read', 'sites:stage_write'];
vi.mock('@/lib/api/auth', async (orig) => ({ ...(await orig<typeof import('@/lib/api/auth')>()), useAuth: () => ({ user: { id: '5', permissions: perms } }) }));

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-14T05:00:00.000Z')); perms = ['sites:read', 'sites:stage_write']; api.mockImplementation(async () => ({ id: '1' })); });
afterEach(() => { vi.useRealTimers(); cleanup(); api.mockReset(); });

const dates = { tu_van: { enteredAt: '2026-12-01T00:00:00.000Z', estimated: false }, khao_sat: { enteredAt: '2026-12-05T00:00:00.000Z', estimated: false }, bao_gia: null, lap_dat: null, van_hanh: null, bao_tri: null };
const wrap = async () => {
  const { StageLine } = await import('./StageLine');
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><StageLine siteId="7" siteName="NM" lifecycleStage="khao_sat" stageDates={dates as never} /></ToastProvider></QueryClientProvider>);
};
const nextBtn = () => screen.getByRole('button', { name: 'Hoàn thành giai đoạn Báo giá hôm nay' });
const calls = () => api.mock.calls.filter((c) => c[0] === '/sites/7/stage-transitions');
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('StageLine one-click', () => {
  it('shows the stage done at once, saves nothing before the window ends, then saves once with today', async () => {
    await wrap();
    fireEvent.click(nextBtn());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('Đã chuyển sang Báo giá.')).toBeTruthy();
    expect(screen.getByText('14/12/2026', { exact: false })).toBeTruthy();
    await tick(5000);
    expect(calls()).toHaveLength(0);
    await tick(1500);
    expect(calls()).toHaveLength(1);
    expect(JSON.parse((calls()[0][1] as RequestInit).body as string)).toEqual({ toStage: 'bao_gia', enteredAt: '2026-12-13T17:00:00.000Z', note: null });
  });
  it('undo inside the window makes no API call', async () => {
    await wrap();
    fireEvent.click(nextBtn());
    fireEvent.click(screen.getByRole('button', { name: 'Hoàn tác' }));
    await tick(10000);
    expect(calls()).toHaveLength(0);
    expect(nextBtn()).toBeTruthy();
  });
  it('flushes on unmount', async () => {
    const r = await wrap();
    fireEvent.click(nextBtn());
    r.unmount();
    await tick(0);
    expect(calls()).toHaveLength(1);
  });
  it('rolls back and errors when the save fails', async () => {
    api.mockImplementation(async () => { throw new Error('x'); });
    await wrap();
    fireEvent.click(nextBtn());
    await tick(6500);
    expect(calls()).toHaveLength(1);
    expect(nextBtn()).toBeTruthy();
    expect(screen.getByText('Không lưu được giai đoạn. Đã hoàn lại.')).toBeTruthy();
  });
  it('only the next stage is clickable; read-only without the permission', async () => {
    const r = await wrap();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    r.unmount(); cleanup(); perms = ['sites:read'];
    await wrap();
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });

  it('no Hoàn tác after the save was sent / succeeded', async () => {
    await wrap();
    fireEvent.click(nextBtn());
    await tick(6500);
    expect(calls()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Hoàn tác' })).toBeNull();
    await tick(5000); // optimistic hold ends even if the site prop never changes
    expect(nextBtn()).toBeTruthy();
  });
  it('failure after unmount still shows the error toast (provider stays mounted)', async () => {
    const { StageLine } = await import('./StageLine');
    let fail!: () => void;
    api.mockImplementation(() => new Promise((_, rej) => { fail = () => rej(new Error('x')); }));
    const tree = (show: boolean) => <QueryClientProvider client={qc}><ToastProvider>{show && <StageLine siteId="7" siteName="NM" lifecycleStage="khao_sat" stageDates={dates as never} />}</ToastProvider></QueryClientProvider>;
    const qc = new QueryClient();
    const r = render(tree(true));
    fireEvent.click(nextBtn());
    r.rerender(tree(false));
    await tick(0);
    expect(calls()).toHaveLength(1);
    fail(); await tick(0);
    expect(screen.getByText('Không lưu được giai đoạn. Đã hoàn lại.')).toBeTruthy();
  });
  it('flush while the save is in flight awaits it: one POST, committed stage returned', async () => {
    const { flushPendingStage } = await import('./pendingStage');
    let ok!: () => void;
    api.mockImplementation(() => new Promise((res) => { ok = () => res({ id: '1' }); }));
    await wrap();
    fireEvent.click(nextBtn());
    await tick(6500);
    expect(calls()).toHaveLength(1);
    let out: unknown = 'unset';
    void flushPendingStage('7').then((v) => { out = v; });
    await tick(0);
    expect(out).toBe('unset'); // still waiting for the in-flight save
    ok(); await tick(0);
    expect(out).toEqual({ to: 'bao_gia', enteredAt: '2026-12-13T17:00:00.000Z' });
    expect(calls()).toHaveLength(1);
  });
  it('beforeunload is guarded only while the undo window is open', async () => {
    await wrap();
    const ev = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    expect(ev()).toBe(false);
    fireEvent.click(nextBtn());
    expect(ev()).toBe(true);
    await tick(6500);
    expect(ev()).toBe(false);
  });
  it('late-UTC instant lands on the Vietnam day; an earlier-or-same latest entry clamps to it', async () => {
    vi.setSystemTime(new Date('2026-12-13T18:00:00.000Z')); // 14/12 01:00 in Vietnam
    await wrap();
    fireEvent.click(nextBtn());
    await tick(6500);
    expect(JSON.parse((calls()[0][1] as RequestInit).body as string).enteredAt).toBe('2026-12-13T17:00:00.000Z'); // start of 14/12 VN
    cleanup(); api.mockClear();
    vi.setSystemTime(new Date('2026-12-03T05:00:00.000Z')); // before the latest entry (05/12): clamp to it
    await wrap();
    fireEvent.click(nextBtn());
    await tick(6500);
    expect(JSON.parse((calls()[0][1] as RequestInit).body as string).enteredAt).toBe('2026-12-05T00:00:00.000Z');
  });
  it('shows the optimistic date even when stageDates is null', async () => {
    const { StageLine } = await import('./StageLine');
    render(<QueryClientProvider client={new QueryClient()}><ToastProvider><StageLine siteId="7" siteName="NM" lifecycleStage="khao_sat" stageDates={null} /></ToastProvider></QueryClientProvider>);
    fireEvent.click(nextBtn());
    expect(screen.getByText('14/12/2026')).toBeTruthy();
    await tick(6500); // settle the save so it cannot leak into the next test
  });

  it('a second advance within the hold window keeps its pending state (hold timer is cancelled)', async () => {
    const { StageLine } = await import('./StageLine');
    const qc = new QueryClient();
    const tree = (stage: string, d: unknown) => <QueryClientProvider client={qc}><ToastProvider><StageLine siteId="7" siteName="NM" lifecycleStage={stage as never} stageDates={d as never} /></ToastProvider></QueryClientProvider>;
    const r = render(tree('khao_sat', dates));
    fireEvent.click(nextBtn());
    await tick(6500); // saved; hold timer (4s) running
    expect(calls()).toHaveLength(1);
    // refetch shows bao_gia
    r.rerender(tree('bao_gia', { ...dates, bao_gia: { enteredAt: '2026-12-13T17:00:00.000Z', estimated: false } }));
    await tick(1000);
    fireEvent.click(screen.getByRole('button', { name: 'Hoàn thành giai đoạn Lắp đặt hôm nay' }));
    await tick(4500); // past the OLD hold time, still inside the new undo window
    expect(screen.getByRole('button', { name: 'Hoàn tác' })).toBeTruthy();
    expect(calls()).toHaveLength(1);
    await tick(2000);
    expect(calls()).toHaveLength(2);
    expect(calls().map((c) => JSON.parse((c[1] as RequestInit).body as string).toStage)).toEqual(['bao_gia', 'lap_dat']);
  });
});
