// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

let perms: string[] = [];
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: { permissions: perms } }) }));
vi.mock('@/lib/api/hooks', () => ({
  useSites: () => ({ data: { items: [{ id: '1', name: 'NM ĐMT Long An 1' }] } }),
  useSimulateTelemetry: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/core', async (orig) => ({ ...(await orig<typeof import('@/core')>()), useToast: () => ({ toast: vi.fn() }) }));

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
    expect(screen.getByRole('button', { name: /Tạo lại kịch bản sụt giảm/ })).toBeTruthy();
  });
});
