// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

let perms: string[] = [];
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: { permissions: perms } }) }));
const useSites = vi.fn((f: { q?: string }) => ({ data: { total: 150, items: f.q ? [{ id: '1', name: 'NM ĐMT Long An 1' }] : [{ id: '9', name: 'A site' }] } }));
vi.mock('@/lib/api/hooks', () => ({
  useSites: (f: { q?: string }) => useSites(f),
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
  it('searches all sites by name through the API (not just the first page)', async () => {
    perms = ['monitoring:simulate'];
    const { default: Page } = await import('./page');
    render(<Page />);
    expect(screen.queryByRole('option', { name: 'NM ĐMT Long An 1' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Tìm công trình'), { target: { value: 'Long An' } });
    await waitFor(() => expect(screen.getByRole('option', { name: 'NM ĐMT Long An 1' })).toBeTruthy());
    expect(useSites).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'Long An' }));
  });
});
