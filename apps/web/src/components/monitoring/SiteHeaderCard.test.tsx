// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { SiteHeaderCard } from './SiteHeaderCard';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(cleanup);

describe('SiteHeaderCard', () => {
  it('has a "Xem công trình" link to the project hub', () => {
    render(<SiteHeaderCard site={{ id: '1', name: 'NM', province: null, connectorVendor: null }} capacityKwp={500} />);
    expect((screen.getByRole('link', { name: 'Xem công trình' }) as HTMLAnchorElement).getAttribute('href')).toBe('/projects/1');
  });
});
