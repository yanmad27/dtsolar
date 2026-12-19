// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SiteFilterChip, siteIdParam } from './SiteFilterChip';

vi.mock('@/lib/api/hooks', () => ({ useSiteDetail: () => ({ data: undefined }) }));
afterEach(cleanup);

describe('siteIdParam', () => {
  it('accepts decimal ids only', () => {
    expect(siteIdParam('12')).toBe('12');
    for (const v of [null, '', 'abc', '1;2', '-3']) expect(siteIdParam(v)).toBe('');
  });
});

describe('SiteFilterChip', () => {
  it('shows the site name and clears from both controls', () => {
    const onClear = vi.fn();
    render(<SiteFilterChip siteId="3" name="Kho lạnh" onClear={onClear} />);
    expect(screen.getByText('Kho lạnh')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc công trình' }));
    fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
    expect(onClear).toHaveBeenCalledTimes(2);
  });
  it('links the site name to the công trình page without clearing', () => {
    const onClear = vi.fn();
    render(<SiteFilterChip siteId="3" name="Kho lạnh" onClear={onClear} />);
    const a = screen.getByRole('link', { name: 'Kho lạnh' }) as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('/projects/3');
    fireEvent.click(a);
    expect(onClear).not.toHaveBeenCalled();
  });
  it('falls back to a linked #id while the name is unknown', () => {
    render(<SiteFilterChip siteId="3" onClear={vi.fn()} />);
    expect((screen.getByRole('link', { name: '#3' }) as HTMLAnchorElement).getAttribute('href')).toBe('/projects/3');
  });
});
