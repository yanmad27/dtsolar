// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: { permissions: ['sites:write'] } }) }));
const site = { id: '1', name: 'NM Long An 1', code: 'LA1', slug: 'la1', customerName: 'KH', capacityKwp: 5200, vendors: ['sungrow'], deviceCount: 7, lifecycleStage: 'bao_tri', status: 'giam_hieu_suat', commissioningDate: null };
vi.mock('@/lib/api/hooks', () => ({ useSites: () => ({ data: { items: [site], total: 1, summary: { total: 1, capacityMwp: 5.2, deviceCount: 7 } }, isLoading: false, error: null, refetch: vi.fn() }) }));
afterEach(() => { cleanup(); push.mockReset(); });

describe('projects list', () => {
  it('name is a real link to the hub and the row click navigates there', async () => {
    const { default: P } = await import('./page');
    render(<P />);
    const a = screen.getByRole('link', { name: 'NM Long An 1' }) as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('/projects/1');
    fireEvent.click(screen.getByText('KH'));
    expect(push).toHaveBeenCalledWith('/projects/1');
  });
});
