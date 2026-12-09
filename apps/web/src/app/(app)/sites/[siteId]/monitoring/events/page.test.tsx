// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('') }));
vi.mock('@/lib/api/hooks', () => ({
  useSiteEvents: () => ({ isPending: false, error: null, refetch: vi.fn(), data: { items: [], total: 0, summary: { from: '2025-01-19T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z', authored: true, simulated: true } } }),
}));
afterEach(cleanup);
describe('site events page', () => {
  it('titles the VN day, not the UTC date of the window start', async () => {
    const { default: Page } = await import('./page');
    await act(async () => { render(<Page params={Promise.resolve({ siteId: '1' })} />); });
    expect(await screen.findByText('Sự kiện ngày 20/01/2025')).toBeTruthy();
  });
});
