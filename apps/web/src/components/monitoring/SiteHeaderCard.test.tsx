// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { SiteHeaderCard } from './SiteHeaderCard';

let perms: string[] = ['alerts:read'];
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: { permissions: perms } }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(() => { cleanup(); perms = ['alerts:read']; });

describe('SiteHeaderCard', () => {
  it('has a "Xem công trình" link to the project hub', () => {
    render(<SiteHeaderCard site={{ id: '1', name: 'NM', province: null, connectorVendor: null }} capacityKwp={500} />);
    expect((screen.getByRole('link', { name: 'Xem công trình' }) as HTMLAnchorElement).getAttribute('href')).toBe('/projects/1');
  });
  it('hides the "Cảnh báo" link from a user without alerts:read, keeping the other site links', () => {
    perms = [];
    render(<SiteHeaderCard site={{ id: '7', name: 'NM Bảy', province: null, connectorVendor: null }} capacityKwp={500} />);
    expect(screen.queryByRole('link', { name: 'Cảnh báo' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Xem công trình' })).toBeTruthy();
  });
  it('links the site name to the project hub and shows a visible "Cảnh báo" link filtered by site', () => {
    render(<SiteHeaderCard site={{ id: '7', name: 'NM Bảy', province: null, connectorVendor: null }} capacityKwp={500} />);
    expect((screen.getByRole('link', { name: 'NM Bảy' }) as HTMLAnchorElement).getAttribute('href')).toBe('/projects/7');
    expect((screen.getByRole('link', { name: 'Cảnh báo' }) as HTMLAnchorElement).getAttribute('href')).toBe('/alerts-analysis?siteId=7');
  });
});
