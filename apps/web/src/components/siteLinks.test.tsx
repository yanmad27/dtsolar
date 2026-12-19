// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SiteNameLink, projectHref, siteAlertsHref, siteMonitoringHref, siteTicketsHref } from './siteLinks';

afterEach(cleanup);

describe('site href helpers', () => {
  it('build the four site-scoped targets from the site id', () => {
    expect(projectHref('5')).toBe('/projects/5');
    expect(siteMonitoringHref('5')).toBe('/sites/5/monitoring');
    expect(siteAlertsHref('5')).toBe('/alerts-analysis?siteId=5');
    expect(siteTicketsHref('5')).toBe('/maintenance?siteId=5');
  });
});

describe('SiteNameLink', () => {
  it('links to the công trình page', () => {
    render(<SiteNameLink siteId="5" name="NM Năm" />);
    expect((screen.getByRole('link', { name: 'NM Năm' }) as HTMLAnchorElement).getAttribute('href')).toBe('/projects/5');
  });
  it('renders plain text without a siteId, "–" without a name, and nothing clickable for both', () => {
    const { container, rerender } = render(<SiteNameLink siteId={null} name="NM" />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(container.textContent).toBe('NM');
    rerender(<SiteNameLink siteId={undefined} name={null} />);
    expect(container.textContent).toBe('–');
  });
  it('stopPropagation keeps the click from reaching a clickable parent; without it the parent sees the click', () => {
    const parent = vi.fn();
    const { rerender } = render(<div onClick={parent}><SiteNameLink siteId="5" name="NM" stopPropagation /></div>);
    fireEvent.click(screen.getByRole('link', { name: 'NM' }));
    expect(parent).not.toHaveBeenCalled();
    rerender(<div onClick={parent}><SiteNameLink siteId="5" name="NM" /></div>);
    fireEvent.click(screen.getByRole('link', { name: 'NM' }));
    expect(parent).toHaveBeenCalledTimes(1);
  });
});
