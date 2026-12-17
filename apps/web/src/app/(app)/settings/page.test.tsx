// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/components/integrations/IntegrationSettings', () => ({ IntegrationSettings: () => null }));

let perms: string[] = [];
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: { permissions: perms } }) }));
const allSites = Array.from({ length: 158 }, (_, i) => ({ id: String(158 - i), name: i === 157 ? 'NM ĐMT Long An 1' : `Site ${158 - i}` }));
vi.mock('@/lib/api/hooks', () => ({
  useAllSites: () => ({ data: allSites }),
  useSimulateTelemetry: (id: string) => ({ mutate: (_v: unknown, o?: { onSuccess?: () => void }) => { simulated.push(id); o?.onSuccess?.(); }, isPending: false }),
}));
const simulated: string[] = [];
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
    expect(arg.description).toMatch(/đặt lại dữ liệu demo/);
    expect(JSON.stringify(arg)).not.toMatch(/tạo lại/i);
  });
  it('states the re-run limit in the description', async () => {
    perms = ['monitoring:simulate'];
    const { default: Page } = await import('./page');
    render(<Page />);
    expect(screen.getByText(/chỉ có tác dụng khi cảnh báo mẫu còn mở/)).toBeTruthy();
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
