// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

let perms: string[] = [];
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: { permissions: perms } }) }));
vi.mock('@/lib/api/hooks', () => ({
  useResetDemoScenario: () => ({ mutate: (_v: unknown, o?: { onSuccess?: (r: { reset: boolean }) => void; onError?: (e: Error) => void }) => { resets.push(1); if (resetOutcome === 'error') o?.onError?.(new Error('Không có kịch bản demo để đặt lại')); else o?.onSuccess?.({ reset: resetOutcome === 'reset' }); }, isPending: false }),
}));
const resets: number[] = [];
let resetOutcome: 'reset' | 'ready' | 'error' = 'reset';
const toast = vi.fn();
vi.mock('@/core', async (orig) => ({ ...(await orig<typeof import('@/core')>()), useToast: () => ({ toast }) }));

afterEach(cleanup);
describe('settings demo tools', () => {
  it('hides "Công cụ demo" without monitoring:simulate', async () => {
    perms = ['monitoring:read'];
    const { default: Page } = await import('./page');
    render(<Page />);
    expect(screen.queryByText('Công cụ demo')).toBeNull();
  });
  it('shows only the org-wide reset with monitoring:simulate; the per-site simulate action moved to the project page', async () => {
    perms = ['monitoring:simulate'];
    const { default: Page } = await import('./page');
    render(<Page />);
    expect(screen.getByText('Công cụ demo')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Đặt lại kịch bản demo/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Chạy mô phỏng sụt giảm/ })).toBeNull();
    expect(screen.queryByLabelText('Công trình')).toBeNull();
  });
  it('points to the project pages for inverter connections', async () => {
    perms = [];
    const { default: Page } = await import('./page');
    render(<Page />);
    expect(screen.getByText(/Kết nối inverter được cấu hình trên trang từng công trình/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Mở danh sách công trình/ }).getAttribute('href')).toBe('/projects');
  });
  it('no longer says an operator reset is required', async () => {
    perms = ['monitoring:simulate'];
    const { default: Page } = await import('./page');
    render(<Page />);
    expect(document.body.textContent).not.toMatch(/người vận hành/);
  });
  const resetFlow = async (outcome: 'reset' | 'ready' | 'error') => {
    perms = ['monitoring:simulate']; resetOutcome = outcome; resets.length = 0; toast.mockClear();
    const { default: Page } = await import('./page');
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: /Đặt lại kịch bản demo/ }));
    expect(resets).toHaveLength(0); // confirm step first
    fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' }));
    expect(resets).toHaveLength(1);
    return toast.mock.calls.at(-1)?.[0];
  };
  it('confirms, then reports a real reset', async () => { expect((await resetFlow('reset')).title).toBe('Đã đặt lại kịch bản demo'); });
  it('reports "already ready" when nothing needed resetting', async () => { expect((await resetFlow('ready')).title).toBe('Kịch bản demo đã sẵn sàng'); });
  it('reports the error', async () => { const a = await resetFlow('error'); expect(a.title).toBe('Không thể đặt lại kịch bản demo'); expect(a.tone).toBe('error'); });
  it('cancelling the confirm does not reset', async () => {
    perms = ['monitoring:simulate']; resets.length = 0;
    const { default: Page } = await import('./page');
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: /Đặt lại kịch bản demo/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    expect(resets).toHaveLength(0);
  });
});
