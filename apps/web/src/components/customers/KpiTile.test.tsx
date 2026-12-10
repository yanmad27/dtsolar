// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { KpiTile, kpiDeltaView } from './KpiTile';

describe('KpiTile delta', () => {
  it('takes the direction from the absolute change even when the percentage rounds to zero', () => {
    expect(kpiDeltaView({ delta: 1, deltaPct: 0 })).toEqual({ dir: 'up', text: '+1 (0,0%)' });
  });
  it('renders an absolute zero with a null percentage as "0"', () => {
    expect(kpiDeltaView({ delta: 0, deltaPct: null })).toEqual({ dir: 'flat', text: '0' });
  });
  it('marks decreases down with the Unicode minus', () => {
    expect(kpiDeltaView({ delta: -2, deltaPct: -33.3 })).toEqual({ dir: 'down', text: '−2 (−33,3%)' });
  });
  it('renders a flat zero when the API percentage is null', () => {
    const { container } = render(<KpiTile label="Đang hoạt động" kpi={{ current: 5, previous: 5, delta: 0, deltaPct: null }} icon={<i />} tone="green" />);
    expect(container.querySelector('[data-delta="flat"]')?.textContent).toBe('0');
  });
  it('renders the line in the tile', () => {
    const { container } = render(<KpiTile label="Đang hoạt động" kpi={{ current: 5, previous: 4, delta: 1, deltaPct: 0 } as never} icon={<i />} tone="green" />);
    expect(container.querySelector('[data-delta="up"]')?.textContent).toContain('+1 (0,0%)');
    expect(container.querySelector('[data-delta="up"]')?.className).toContain('text-brand-700');
  });
});
