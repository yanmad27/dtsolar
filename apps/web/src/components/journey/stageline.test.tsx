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
});
