// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const site = { id: '9', name: 'NM Chín', customerName: 'KH', province: 'Long An', vendors: [], telemetrySource: 'vendor', capacityKwp: 100, status: 'dang_van_hanh' };
vi.mock('@/lib/api/hooks', () => ({ useSites: () => ({ data: { items: [site], total: 1 }, isLoading: false, error: null, refetch: vi.fn() }) }));
vi.mock('@/components/monitoring/VendorBadges', () => ({ VendorBadges: () => null }));
afterEach(cleanup);

describe('monitoring list site links', () => {
  it('the name goes to the công trình page and a visible "Giám sát" link keeps monitoring one click away', async () => {
    const { default: Page } = await import('./page');
    render(<Page />);
    expect((screen.getByRole('link', { name: 'NM Chín' }) as HTMLAnchorElement).getAttribute('href')).toBe('/projects/9');
    expect((screen.getByRole('link', { name: 'Giám sát NM Chín' }) as HTMLAnchorElement).getAttribute('href')).toBe('/sites/9/monitoring');
  });
});
