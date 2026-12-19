// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { AlertDto } from '@dt/shared';
import { AnalysisPanel } from './AnalysisPanel';

afterEach(cleanup);

describe('AnalysisPanel site back-link', () => {
  const mk = (siteId?: string) => ({ id: '1', siteId, siteName: 'NM Long An 1', title: 't', severity: 'cao', status: 'mo', detectedAt: '2025-01-20T02:24:00.000Z', changePercent: -18.7 }) as unknown as AlertDto;
  it('links the site name to the project hub when siteId is present, plain text otherwise', () => {
    const { unmount } = render(<AnalysisPanel alert={mk('1')} simulatedBadge={false} body={null} actions={null} />);
    expect((screen.getByRole('link', { name: 'NM Long An 1' }) as HTMLAnchorElement).getAttribute('href')).toBe('/projects/1');
    expect((screen.getByRole('link', { name: 'Xem giám sát' }) as HTMLAnchorElement).getAttribute('href')).toBe('/sites/1/monitoring');
    unmount();
    render(<AnalysisPanel alert={mk()} simulatedBadge={false} body={null} actions={null} />);
    expect(screen.queryByRole('link', { name: 'NM Long An 1' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Xem giám sát' })).toBeNull();
  });
});

describe('AnalysisPanel action row', () => {
  it('wraps with a gap so narrow viewports stack the buttons', () => {
    const alert = { id: '1', siteName: 'NM', title: 't', severity: 'high', status: 'open', detectedAt: '2025-01-20T02:24:00.000Z', changePercent: -18.7 } as unknown as AlertDto;
    render(<AnalysisPanel alert={alert} simulatedBadge={false} body={null} actions={<button type="button">A</button>} />);
    const row = screen.getByTestId('analysis-actions');
    expect(row.className).toContain('flex-wrap');
    expect(row.className).toContain('gap-y-2');
  });
});
