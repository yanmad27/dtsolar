// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/components/integrations/IntegrationSettings', () => ({ IntegrationSettings: () => null }));

let perms: string[] = [];
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: { permissions: perms } }) }));
const allSites = Array.from({ length: 158 }, (_, i) => ({ id: String(158 - i), name: i === 157 ? 'NM ĐMT Long An 1' : `Site ${158 - i}` }));
vi.mock('@/lib/api/hooks', () => ({
  useAllSites: () => ({ data: allSites }),
  useResetDemoScenario: () => ({ mutate: (_v: unknown, o?: { onSuccess?: (r: { reset: boolean }) => void; onError?: (e: Error) => void }) => { resets.push(1); if (resetOutcome === 'error') o?.onError?.(new Error('Không có kịch bản demo để đặt lại')); else o?.onSuccess?.({ reset: resetOutcome === 'reset' }); }, isPending: false }),
  useSimulateTelemetry: (id: string) => ({ mutate: (_v: unknown, o?: { onSuccess?: () => void }) => { simulated.push(id); o?.onSuccess?.(); }, isPending: false }),
}));
const simulated: string[] = [];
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
  it('shows the re-arm button with monitoring:simulate', async () => {
    perms = ['monitoring:simulate'];
    const { default: Page } = await import('./page');
    render(<Page />);
    expect(screen.getByText('Công cụ demo')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Chạy mô phỏng sụt giảm/ })).toBeTruthy();
  });
  it('lists all 158 sites, including demo site id 1, and re-arms the chosen one', async () => {
    perms = ['monitoring:simulate'];
    const { default: Page } = await import('./page');
    render(<Page />);
    expect(screen.getAllByRole('option')).toHaveLength(158);
    fireEvent.change(screen.getByLabelText('Công trình'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: /Chạy mô phỏng sụt giảm/ }));
    expect(simulated.at(-1)).toBe('1');
    const arg = toast.mock.calls.at(-1)?.[0];
    expect(arg.title).toBe('Đã chạy mô phỏng sụt giảm');
    expect(arg.description).toMatch(/Đặt lại kịch bản demo/);
    expect(JSON.stringify(arg)).not.toMatch(/tạo lại/i);
  });
  it('states the re-run limit in the description', async () => {
    perms = ['monitoring:simulate'];
    const { default: Page } = await import('./page');
    render(<Page />);
    expect(screen.getByText(/chỉ có tác dụng khi cảnh báo mẫu còn mở/)).toBeTruthy();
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
  it('narrows the list by name', async () => {
    perms = ['monitoring:simulate'];
    const { default: Page } = await import('./page');
    render(<Page />);
    fireEvent.change(screen.getByLabelText('Tìm công trình'), { target: { value: 'long an' } });
    await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1));
    expect(screen.getByRole('option', { name: 'NM ĐMT Long An 1' })).toBeTruthy();
  });
});
