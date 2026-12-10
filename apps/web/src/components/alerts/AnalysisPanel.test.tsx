// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { AlertDto } from '@dt/shared';
import { AnalysisPanel } from './AnalysisPanel';

afterEach(cleanup);

describe('AnalysisPanel action row', () => {
  it('wraps with a gap so narrow viewports stack the buttons', () => {
    const alert = { id: '1', siteName: 'NM', title: 't', severity: 'high', status: 'open', detectedAt: '2025-01-20T02:24:00.000Z', changePercent: -18.7 } as unknown as AlertDto;
    render(<AnalysisPanel alert={alert} simulatedBadge={false} body={null} actions={<button type="button">A</button>} />);
    const row = screen.getByTestId('analysis-actions');
    expect(row.className).toContain('flex-wrap');
    expect(row.className).toContain('gap-y-2');
  });
});
