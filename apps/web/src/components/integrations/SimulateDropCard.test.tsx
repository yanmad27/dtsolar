// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

let perms: string[] = [];
const simulated: string[] = [];
const toast = vi.fn();
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: { permissions: perms } }) }));
vi.mock('@/lib/api/hooks', () => ({ useSimulateTelemetry: (id: string) => ({ mutate: (_v: unknown, o?: { onSuccess?: () => void }) => { simulated.push(id); o?.onSuccess?.(); }, isPending: false }) }));
vi.mock('@/core', async (orig) => ({ ...(await orig<typeof import('@/core')>()), useToast: () => ({ toast }) }));
const { SimulateDropCard } = await import('./SimulateDropCard');

afterEach(cleanup);
describe('SimulateDropCard', () => {
  it('is hidden without monitoring:simulate', () => {
    perms = ['monitoring:read'];
    render(<SimulateDropCard siteId="7" />);
    expect(screen.queryByText('Công cụ demo')).toBeNull();
  });
  it('simulates the page site and points to the reset in Cài đặt', () => {
    perms = ['monitoring:simulate'];
    render(<SimulateDropCard siteId="7" />);
    expect(screen.getByText(/chỉ có tác dụng khi cảnh báo mẫu còn mở/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Chạy mô phỏng sụt giảm/ }));
    expect(simulated.at(-1)).toBe('7');
    expect(toast.mock.calls.at(-1)?.[0].description).toMatch(/Đặt lại kịch bản demo/);
  });
});
