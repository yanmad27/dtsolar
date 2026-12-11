// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OnboardingItemKey, TOUR_STEPS, type OnboardingDto } from '@dt/shared';

const api = vi.fn();
vi.mock('@/lib/api/client', () => ({ api: (...a: unknown[]) => api(...a), HttpError: class extends Error {} }));
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: { id: '1' } }) }));
vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard' }));
import { OnboardingHost } from './OnboardingHost';

const items = (done: OnboardingItemKey[]) => Object.values(OnboardingItemKey).map((key) => ({ key, done: done.includes(key), doneAt: null }));
const dto = (o: { auto?: boolean; status?: OnboardingDto['tour']['status']; step?: number; dismissed?: boolean; done?: OnboardingItemKey[] } = {}): OnboardingDto => ({
  tour: { status: o.status ?? 'pending', step: o.step ?? 0, shouldAutoStart: o.auto ?? true },
  checklist: { dismissed: o.dismissed ?? false, done: (o.done ?? []).length, total: 5, items: items(o.done ?? []) },
});
let server: OnboardingDto;
const patches = () => api.mock.calls.filter((c) => c[1]?.method === 'PATCH').map((c) => JSON.parse(c[1].body));

function mountNav() { // sidebar anchors the tour points at; jsdom has no layout so give them a rect
  for (const s of TOUR_STEPS) {
    const m = /href="([^"]+)"/.exec(s.target);
    if (!m) continue;
    const a = document.createElement('a'); a.href = m[1]!; a.textContent = s.title;
    a.getBoundingClientRect = () => ({ top: 100, left: 10, width: 200, height: 40, right: 210, bottom: 140, x: 10, y: 100, toJSON: () => ({}) });
    a.getClientRects = () => [a.getBoundingClientRect()] as unknown as DOMRectList;
    document.body.appendChild(a);
  }
}
const renderHost = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><OnboardingHost /></QueryClientProvider>);

beforeEach(() => {
  server = dto();
  api.mockImplementation(async (path: string, init?: RequestInit) => {
    if (init?.method === 'PATCH') {
      const b = JSON.parse(init.body as string);
      if (b.reset) server = dto({ auto: true });
      else if (b.tour) server = { ...server, tour: { ...server.tour, ...b.tour, shouldAutoStart: false } };
      if (b.checklistDismissed !== undefined) server = { ...server, checklist: { ...server.checklist, dismissed: b.checklistDismissed } };
      return server;
    }
    return server;
  });
  mountNav();
});
afterEach(() => { cleanup(); document.body.innerHTML = ''; api.mockReset(); });

describe('tour', () => {
  it('auto-starts, advances/goes back with PATCH progress, and finishes as completed', async () => {
    renderHost();
    expect(await screen.findByRole('dialog', { name: /Tổng quan/ })).toBeTruthy();
    expect(screen.getByText(`1/${TOUR_STEPS.length}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp' }));
    expect(await screen.findByRole('dialog', { name: /Khách hàng/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại' }));
    expect(await screen.findByRole('dialog', { name: /Tổng quan/ })).toBeTruthy();
    expect(patches()).toEqual([{ tour: { status: 'in_progress', step: 1 } }, { tour: { status: 'in_progress', step: 0 } }]);
    for (let n = 0; n < TOUR_STEPS.length - 1; n++) fireEvent.click(screen.getByRole('button', { name: 'Tiếp' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hoàn thành' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(patches().at(-1)).toEqual({ tour: { status: 'completed' } });
  });
  it('skip button and Esc both PATCH skipped', async () => {
    const { unmount } = renderHost();
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ qua' }));
    await waitFor(() => expect(patches()).toEqual([{ tour: { status: 'skipped' } }]));
    unmount(); api.mockClear(); server = dto();
    renderHost();
    fireEvent.keyDown(await screen.findByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(patches()).toEqual([{ tour: { status: 'skipped' } }]));
  });
  it('arrow keys move between steps', async () => {
    renderHost();
    const d = await screen.findByRole('dialog');
    fireEvent.keyDown(d, { key: 'ArrowRight' });
    expect(await screen.findByRole('dialog', { name: /Khách hàng/ })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowLeft' });
    expect(await screen.findByRole('dialog', { name: /Tổng quan/ })).toBeTruthy();
  });
  it('resumes at the saved step and highlights the target', async () => {
    server = dto({ status: 'in_progress', step: 3 });
    renderHost();
    expect(await screen.findByRole('dialog', { name: /Giám sát/ })).toBeTruthy();
    expect(screen.getByTestId('tour-spotlight')).toBeTruthy();
  });
  it('falls back to a centred card (no spotlight) when the target is missing', async () => {
    server = dto({ status: 'in_progress', step: TOUR_STEPS.length - 1 }); // support widget anchor is not mounted
    renderHost();
    expect(await screen.findByRole('dialog', { name: /Trợ giúp/ })).toBeTruthy();
    expect(screen.queryByTestId('tour-spotlight')).toBeNull();
  });
});

describe('demo / not auto-started', () => {
  it('shouldAutoStart=false shows no tour; manual replay starts it from step 1 via reset', async () => {
    server = dto({ auto: false, status: 'pending' });
    renderHost();
    await screen.findByText(/Bắt đầu nhanh · 0\/5/);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Bắt đầu nhanh/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Xem lại hướng dẫn' }));
    expect(await screen.findByRole('dialog', { name: /Tổng quan/ })).toBeTruthy();
    expect(patches()).toEqual([{ reset: true, checklistDismissed: false }]);
  });
});

describe('checklist', () => {
  beforeEach(() => { server = dto({ auto: false, done: [OnboardingItemKey.CREATE_CUSTOMER, OnboardingItemKey.ADD_SITE] }); });
  it('shows x/N, item links and done state', async () => {
    renderHost();
    fireEvent.click(await screen.findByRole('button', { name: /Bắt đầu nhanh · 2\/5/ }));
    expect(screen.getByRole('link', { name: 'Tạo khách hàng đầu tiên' }).getAttribute('href')).toBe('/customers');
    expect(screen.getByRole('link', { name: 'Thêm công trình' }).getAttribute('href')).toBe('/projects/add');
    expect(screen.getByRole('link', { name: 'Tạo phiếu bảo trì' }).getAttribute('href')).toBe('/maintenance');
    expect(screen.getAllByText('Đã hoàn thành')).toHaveLength(2);
  });
  it('dismiss PATCHes checklistDismissed and hides the chip; the open event brings it back', async () => {
    renderHost();
    fireEvent.click(await screen.findByRole('button', { name: /Bắt đầu nhanh/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn' }));
    await waitFor(() => expect(screen.queryByTestId('onboarding-checklist')).toBeNull());
    expect(patches()).toEqual([{ checklistDismissed: true }]);
    act(() => { window.dispatchEvent(new CustomEvent('dt:onboarding:open')); });
    expect(await screen.findByRole('region', { name: 'Bắt đầu nhanh' })).toBeTruthy();
  });
});
