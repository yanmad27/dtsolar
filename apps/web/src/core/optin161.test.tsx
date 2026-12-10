// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('recharts', async (orig) => {
  const mod = await orig<typeof import('recharts')>();
  const { cloneElement } = await import('react');
  return { ...mod, ResponsiveContainer: ({ children }: { children: React.ReactElement }) => cloneElement(children, { width: 700, height: 280 } as object) };
});
afterEach(cleanup);
import { Card, ComboChart, DatePicker, DonutChart, LineChart, Textarea } from '@/core';

const data = [{ d: '2026-01-14', e: 52.1, p: 80 }, { d: '2026-01-15', e: 55.3, p: 82 }];

describe('opt-in core props (#161)', () => {
  it('keeps the figure name with a hidden title', () => {
    render(<ComboChart data={data} xKey="d" xType="date" title="" ariaLabel="Sản lượng điện 7 ngày" bars={[{ key: 'e', label: 'E' }]} lines={[{ key: 'p', label: 'P' }]} />);
    expect(screen.getByRole('figure', { name: 'Sản lượng điện 7 ngày' })).toBeTruthy();
    cleanup();
    render(<DonutChart title="" ariaLabel="Trạng thái công trình" data={[{ name: 'a', value: 1 }]} />);
    expect(screen.getByRole('figure', { name: 'Trạng thái công trình' })).toBeTruthy();
  });
  it('bar gradient, label size and line weight apply only when asked', () => {
    const { container, rerender } = render(<ComboChart data={data} xKey="d" title="t" bars={[{ key: 'e', label: 'E' }]} lines={[{ key: 'p', label: 'P' }]} barLabels />);
    expect(container.querySelector('linearGradient')).toBeNull();
    expect(container.querySelector('.recharts-line-curve')?.getAttribute('stroke-width')).toBe('2');
    rerender(<ComboChart data={data} xKey="d" title="t" bars={[{ key: 'e', label: 'E' }]} lines={[{ key: 'p', label: 'P' }]} barLabels barGradient lineWidth={3} barLabelSize={14} />);
    expect(container.querySelector('linearGradient')).not.toBeNull();
    expect(container.querySelector('.recharts-line-curve')?.getAttribute('stroke-width')).toBe('3');
    expect(container.querySelector('.recharts-label-list text')?.getAttribute('font-size')).toBe('14');
  });
  it('donut ring radii and legend sizing are opt-in', () => {
    const { container } = render(<DonutChart title="t" data={[{ name: 'a', value: 1 }]} legend="right" ringRadii={[40, 100]} legendNameSize={15} legendNameWeight={700} />);
    expect(container.querySelector('[data-testid="donut-legend"] span.block')?.getAttribute('style')).toContain('font-size: 15px');
  });
  it('xy charts accept a tooltip formatter', () => {
    expect(() => render(<LineChart data={data} xKey="d" series={[{ key: 'e', label: 'E' }]} title="t" tooltipFormatter={(v, n) => `${n}: ${v}`} />)).not.toThrow();
  });
  it('Textarea leading icon and in-field counter; default counter stays below', () => {
    const { container, rerender } = render(<Textarea id="t" label="L" limit={10} defaultValue="abc" />);
    expect(container.querySelector('#t-count')?.className).toContain('text-right');
    rerender(<Textarea id="t" label="L" limit={10} defaultValue="abc" leadingIcon={<i data-testid="ic" />} counterInField />);
    expect(screen.getByTestId('ic')).toBeTruthy();
    expect(container.querySelector('#t-count')?.className).toContain('absolute');
    expect(container.querySelector('#t-count')?.textContent).toBe('3 / 10');
  });
  it('DatePicker trailing icon', () => {
    render(<DatePicker id="d" label="D" value="2026-01-14" onChange={() => {}} trailingIcon={<i data-testid="tr" />} triggerInField />);
    expect(screen.getByTestId('tr')).toBeTruthy();
  });
  it('Card compactHeader shortens the header gap', () => {
    const { container } = render(<Card title="x" headerDivider compactHeader>c</Card>);
    expect(container.querySelector('h2')?.parentElement?.className).toContain('pb-2');
  });
});
