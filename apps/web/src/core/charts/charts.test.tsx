// @vitest-environment jsdom
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';

vi.mock('recharts', async (orig) => {
  const mod = await orig<typeof import('recharts')>();
  const { cloneElement } = await import('react');
  return { ...mod, ResponsiveContainer: ({ children }: { children: React.ReactElement }) => { (globalThis as { __rcChild?: unknown }).__rcChild = children; return cloneElement(children, { width: 700, height: 280 } as object); } };
});
afterEach(cleanup);
import { describe, expect, it } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { YAxis } from 'recharts';
import { renderToStaticMarkup } from 'react-dom/server';
import { AreaChart, type AreaChartProps, ComboChart, DonutChart, areaTooltipRows, areaTooltipItems, tooltipRightPosition, comboBarLabel, donutLegendText, donutPercent } from '@/core';

const data = [{ d: '2026-01-14', e: 52.1, p: 80 }, { d: '2026-01-15', e: 55.3, p: 82 }];
const status = [{ name: 'Đang hoạt động', value: 130, color: '#16a34a' }, { name: 'Giảm hiệu suất', value: 20 }, { name: 'Sự cố', value: 8 }];

/** Outer/inner radius and the distance between the end of sector 0 and the start of sector 1 (outer edge). */
function sectorGeometry(root: HTMLElement) {
  const paths = [...root.querySelectorAll('.recharts-pie-sector path')].map((p) => p.getAttribute('d') ?? '');
  const num = (x: string) => x.split(',').map(Number);
  const arcs = [...paths[0].matchAll(/A\s*([\d.]+)\s*,\s*[\d.]+\s*,\s*\d\s*,\s*\d\s*,\s*\d\s*,\s*([-\d.e]+)\s*,\s*([-\d.e]+)/g)];
  const end = [Number(arcs[0][2]), Number(arcs[0][3])];
  const start = num(paths[1].match(/M\s*([-\d.,]+)/)![1]);
  return { outer: Number(arcs[0][1]), inner: Number(arcs[1][1]), gap: Math.hypot(end[0] - start[0], end[1] - start[1]) };
}

describe('chart parity (#61)', () => {
  it('formats bar labels and donut shares in vi-VN', () => {
    expect(comboBarLabel(52.1)).toBe('52,1');
    expect(comboBarLabel(1234.56)).toBe('1.234,6');
    const v = [130, 20, 8];
    expect(v.map((_, i) => donutPercent(v, i))).toEqual(['82,3%', '12,6%', '5,1%']);
    expect(donutLegendText(v, 0)).toBe('130 (82,3%)');
    expect(donutLegendText(v, 2)).toBe('8 (5,1%)');
    expect(donutPercent([0, 0], 0)).toBe('0,0%');
  });

  it('donut shares always sum to exactly 100,0 (largest remainder)', () => {
    for (const v of [[1, 1, 1], [1, 1, 1, 1, 1, 1, 1], [5, 3, 2, 7, 11], [130, 20, 8], [2, 1]]) {
      const sum = v.reduce((n, _, i) => n + Number(donutPercent(v, i).replace('%', '').replace(',', '.')), 0);
      expect(Math.round(sum * 10)).toBe(1000);
    }
  });

  it('donut renders centre label and right legend with count and percent', () => {
    const { getByTestId } = render(<div style={{ width: 400, height: 300 }}><DonutChart title="Trạng thái" data={status} legend="right" center={{ value: '158', caption: 'công trình' }} segmentLabels height={240} /></div>);
    expect(getByTestId('donut-center').textContent).toBe('158công trình');
    const legend = getByTestId('donut-legend').textContent;
    expect(legend).toContain('Đang hoạt động');
    expect(legend).toContain('130 (82,3%)');
    expect(legend).toContain('20 (12,6%)');
  });

  it('donut keeps working with the old props', () => {
    expect(renderToStaticMarkup(<DonutChart title="Cảnh báo" data={status} />)).toContain('aria-label="Cảnh báo"');
  });

  it('combo renders header slot, axis titles and still accepts old props', () => {
    const html = renderToStaticMarkup(<ComboChart title="Sản lượng điện 7 ngày" xKey="d" data={data} bars={[{ key: 'e', label: 'Sản lượng (MWh)' }]} lines={[{ key: 'p', label: 'Hiệu suất (PR)' }]}
      barAxisTitle="Sản lượng (MWh)" lineAxisTitle="Hiệu suất (PR)" barDomain={[0, 70]} lineDomain={[70, 100]} barLabels lineMarkers header={<b>Tổng 405,8 MWh</b>} />);
    expect(html).toContain('Tổng 405,8 MWh');
    expect(renderToStaticMarkup(<ComboChart title="x" xKey="d" data={data} bars={[{ key: 'e', label: 'E' }]} lines={[{ key: 'p', label: 'P' }]} barUnit="MWh" lineUnit="%" />)).toContain('aria-label="x"');
  });

  it('combo draws axis titles, bar labels and white-dot markers in the DOM', () => {
    const { container } = render(<ComboChart title="t" xKey="d" xType="date" shortDate data={data} height={280}
      bars={[{ key: 'e', label: 'Sản lượng (MWh)' }]} lines={[{ key: 'p', label: 'Hiệu suất (PR)' }]} barAxisTitle="Sản lượng (MWh)" lineAxisTitle="Hiệu suất (PR)" barDomain={[0, 70]} lineDomain={[70, 100]} barLabels lineMarkers />);
    const text = container.textContent ?? '';
    expect(text).toContain('52,1');
    expect(text).toContain('55,3');
    expect(text).toContain('14/01');
    expect(text).toContain('Hiệu suất (PR)');
    expect(container.querySelectorAll('.recharts-line-dots circle[fill="#fff"]').length).toBe(2);
  });

  it('area tooltip rows combine value and extras with units', () => {
    const rows = areaTooltipRows({ h: '12:00', mw: 61.2, pr: 78.4 }, { key: 'mw', label: 'Công suất' }, 'MWp', [{ key: 'pr', label: 'PR', unit: '%' }]);
    expect(rows).toEqual(['Công suất: 61,2 MWp', 'PR: 78,4 %']);
  });

  it('area chart mounts with the figure label', () => {
    expect(renderToStaticMarkup(<AreaChart title="Công suất" xKey="h" data={[{ h: '12:00', mw: 61.2 }]} series={{ key: 'mw', label: 'Công suất' }} yAxisTitle="Công suất (MWp)" markers />)).toContain('aria-label="Công suất"');
  });

  it('donut shows authored percents as given in labels, legend and text alternative', () => {
    expect(donutPercent([130, 20, 8], 1, [82.3, 12.7, 5])).toBe('12,7%');
    expect(donutLegendText([130, 20, 8], 2, [82.3, 12.7, 5])).toBe('8 (5,0%)');
    const { getByTestId } = render(<DonutChart title="Trạng thái" data={status} legend="right" segmentLabels percents={[82.3, 12.7, 5]} height={240} />);
    expect(getByTestId('donut-legend').textContent).toContain('20 (12,7%)');
    expect(getByTestId('chart-table').textContent).toContain('5,0%');
  });

  it('every chart exposes a described-by text table with values and units', () => {
    const { container, getByTestId } = render(<ComboChart title="Combo" xKey="d" xType="date" data={data} bars={[{ key: 'e', label: 'Sản lượng' }]} lines={[{ key: 'p', label: 'PR' }]} barUnit="MWh" lineUnit="%" />);
    const fig = container.querySelector('figure')!;
    expect(document.getElementById(fig.getAttribute('aria-describedby')!)).toBe(getByTestId('chart-table'));
    expect(getByTestId('chart-table').textContent).toContain('14/01/2026');
    expect(getByTestId('chart-table').textContent).toContain('52,1 MWh');
    expect(getByTestId('chart-table').textContent).toContain('80 %');
    const d = render(<DonutChart title="D" data={status} legend="right" />);
    expect(d.getAllByLabelText('Sự cố: 8 (5,1%)').length).toBe(1);
  });

  it('combo applies domains and tick counts (70%…100%, 0…70)', () => {
    const { container } = render(<ComboChart title="t" xKey="d" xType="date" data={data} height={280} bars={[{ key: 'e', label: 'E' }]} lines={[{ key: 'p', label: 'P' }]}
      lineUnit="%" barDomain={[0, 70]} lineDomain={[70, 100]} barTickCount={8} lineTickCount={7} />);
    const ticks = (cls: string) => [...container.querySelectorAll(`${cls} .recharts-cartesian-axis-tick-value`)].map((n) => n.textContent);
    expect(ticks('.yAxis.recharts-yAxis:not(.right)')).toBeDefined();
    const all = [...container.querySelectorAll('.recharts-yAxis .recharts-cartesian-axis-tick-value')].map((n) => n.textContent);
    expect(all).toEqual(expect.arrayContaining(['0', '70', '70%', '85%', '100%']));
  });

  it('area chart: legend, secondary series, unique gradient ids and hover tooltip with extras', () => {
    const rows = [{ h: '11:00', mw: 58, mw2: 50, pr: 77 }, { h: '12:00', mw: 61.2, mw2: 52, pr: 78.4 }, { h: '13:00', mw: 59, mw2: 51, pr: 78 }];
    const props: Omit<AreaChartProps, 'title'> = { xKey: 'h', data: rows, series: { key: 'mw', label: 'Công suất (MWp)' }, secondary: { key: 'mw2', label: 'Dự báo' }, valueUnit: 'MWp', tooltipExtra: [{ key: 'pr', label: 'PR', unit: '%' }], legend: true, height: 260 };
    const { container, getAllByTestId } = render(<><AreaChart title="A" {...props} /><AreaChart title="B" {...props} /></>);
    expect(container.textContent).toContain('Công suất (MWp)');
    expect(container.querySelectorAll('.recharts-line').length).toBe(2); // secondary series rendered in both
    const ids = [...container.querySelectorAll('linearGradient')].map((g) => g.id);
    expect(new Set(ids).size).toBe(2);
    expect(getAllByTestId('chart-table')[0].textContent).toContain('78,4 %');
    const wrap = container.querySelector('.recharts-wrapper')!;
    fireEvent.mouseMove(wrap, { clientX: 350, clientY: 120 });
    const tip = container.querySelector('[data-testid="area-tooltip"]');
    expect(tip?.textContent).toBe('12:00Công suất (MWp): 61,2 MWpDự báo: 52 MWpPR: 78,4 %');
    fireEvent.mouseLeave(wrap);
    fireEvent.mouseMove(wrap, { clientX: 100, clientY: 120 });
    expect(container.querySelector('[data-testid="area-tooltip"]')?.textContent).toBe('11:00Công suất (MWp): 58 MWpDự báo: 50 MWpPR: 77 %');
  });

  it('area chart opt-ins (#143): yMax ticks, rich tooltip, title size, right placement; defaults unchanged', () => {
    const rows = [{ h: '11:00', mw: 58 }, { h: '12:00', mw: 61.2 }, { h: '13:00', mw: 59 }];
    const base = { title: 'A', xKey: 'h', data: rows, series: { key: 'mw', label: 'Công suất' }, valueUnit: 'MWp', height: 260 } as const;
    const hover = (c: HTMLElement) => { const w = c.querySelector('.recharts-wrapper')!; fireEvent.mouseMove(w, { clientX: 350, clientY: 120 }); return c.querySelector('[data-testid="area-tooltip"]') as HTMLElement; };
    const ticksOf = (c: HTMLElement) => [...c.querySelectorAll('.recharts-yAxis .recharts-cartesian-axis-tick-value')].map((t) => t.textContent);
    // default path: plain rows, no rich/placement markers
    const d = render(<AreaChart {...base} />);
    const dt = hover(d.container);
    expect(dt.textContent).toBe('12:00Công suất: 61,2 MWp');
    expect(dt.querySelector('[data-testid="area-tooltip-row"]')).toBeNull();
    expect(dt.getAttribute('data-placement')).toBeNull();
    d.unmount();
    // yTickStep alone (DayView-style): unchanged ticks 0..70 for max 61.2, no interval override
    const st = render(<AreaChart {...base} yTickStep={10} />);
    expect(ticksOf(st.container)).toEqual(['0', '10', '20', '30', '40', '50', '60', '70']);
    st.unmount();
    // yMax headroom: top 80 for data max 61.2
    const y = render(<AreaChart {...base} yMax={80} yTickStep={10} />);
    expect(ticksOf(y.container)).toEqual(['0', '10', '20', '30', '40', '50', '60', '70', '80']);
    y.unmount();
    // non-multiple yMax rounds up to the next step
    const nm = render(<AreaChart {...base} yMax={75} yTickStep={10} />);
    expect(ticksOf(nm.container).at(-1)).toBe('80');
    nm.unmount();
    // data above yMax is never clipped
    const hi = render(<AreaChart {...base} data={[{ h: '1', mw: 95 }, { h: '2', mw: 90 }]} yMax={80} yTickStep={10} />);
    expect(ticksOf(hi.container).at(-1)).toBe('100');
    hi.unmount();
    // invalid yMax ignored
    const bad = render(<AreaChart {...base} yMax={-5} yTickStep={10} />);
    expect(ticksOf(bad.container).at(-1)).toBe('70');
    bad.unmount();
    // rich tooltip
    expect(areaTooltipItems(rows[1], base.series, 'MWp')).toEqual([{ label: 'Công suất', value: '61,2 MWp', color: expect.any(String) }]);
    const r = render(<AreaChart {...base} tooltipRich />);
    const rt = hover(r.container);
    expect(rt.querySelectorAll('[data-testid="area-tooltip-dot"]').length).toBe(1);
    expect(rt.querySelector('b')?.textContent).toBe('61,2 MWp');
    r.unmount();
    // right placement
    const p = render(<AreaChart {...base} tooltipPlacement="right" />);
    expect(hover(p.container).getAttribute('data-placement')).toBe('right');
    p.unmount();
    // right placement wins over tooltipAbove: legacy above classes absent
    const both = render(<AreaChart {...base} tooltipAbove tooltipPlacement="right" />);
    const bt = hover(both.container);
    expect(bt.getAttribute('data-above')).toBeNull();
    expect(bt.className).not.toContain('-translate-y-full');
    expect(bt.className).not.toContain('-mt-3');
    both.unmount();
    // y title size: label font size + wider axis
    const t = render(<AreaChart {...base} yAxisTitle="Công suất (MWp)" yAxisTitleSize={14} />);
    expect(t.container.querySelector('.recharts-label')?.getAttribute('font-size') ?? t.container.querySelector('.recharts-label')?.outerHTML).toContain('14');
    expect(t.container.querySelector('.recharts-yAxis')?.innerHTML).toContain('width="60"');
  });

  it('tooltipRightPosition: right of point, flips at right edge, clamps top/bottom', () => {
    const plot = { left: 60, top: 8, width: 400, height: 200 };
    const t = { width: 120, height: 70, plot };
    expect(tooltipRightPosition({ ...t, pointX: 200, pointY: 100 })).toEqual({ x: 212, y: 60 });
    expect(tooltipRightPosition({ ...t, pointX: 400, pointY: 100 })).toEqual({ x: 268, y: 60 });
    expect(tooltipRightPosition({ ...t, pointX: 200, pointY: 20 }).y).toBe(8);
    expect(tooltipRightPosition({ ...t, pointX: 200, pointY: 205 }).y).toBe(138);
  });

  it('regression: default donut and combo props render with the original geometry', () => {
    const d = render(<DonutChart title="Cảnh báo" data={status} />);
    expect(d.container.querySelectorAll('.recharts-pie-sector').length).toBe(3);
    const g = sectorGeometry(d.container);
    expect(g.outer).toBeCloseTo(108, 0); // 80 % of the 135px max radius
    expect(g.inner / g.outer).toBeCloseTo(55 / 80, 2);
    expect(g.gap).toBeGreaterThan(1); // 2° paddingAngle leaves a visible gap between sectors
    const w = render(<DonutChart title="W" data={status} ring="wide" />);
    const wg = sectorGeometry(w.container);
    expect(wg.inner / wg.outer).toBeCloseTo(52 / 98, 2);
    expect(wg.gap).toBeLessThan(0.01);
    expect(d.queryByTestId('donut-center')).toBeNull();
    expect(d.container.querySelector('.recharts-wrapper')?.textContent).not.toMatch(/\d%/);
    const c = render(<ComboChart title="C" xKey="d" xType="date" data={data} bars={[{ key: 'e', label: 'E' }]} lines={[{ key: 'p', label: 'P' }]} barUnit="MWh" lineUnit="%" />);
    expect(c.container.querySelectorAll('.recharts-bar-rectangle').length).toBe(2);
    expect(c.container.querySelectorAll('.recharts-line-dots circle').length).toBe(0);
  });
});

describe('exact-match opt-in props (#171)', () => {
  const bars = [{ key: 'e', label: 'Sản lượng' }];
  const lines = [{ key: 'p', label: 'PR' }];
  it('ComboChart: opaque gradient stops, black labels, solid grid, no tick lines', () => {
    const { container } = render(<ComboChart data={data} xKey="d" xType="date" title="" ariaLabel="c" bars={bars} lines={lines} barGradient barGradientColors={['#88df7d', '#82e07b', '#a9ee94']} barLabels barLabelColor="#000" tickSize={14} tickLines={false} gridStyle="solid" gridColor="#eef0f3" />);
    expect([...container.querySelectorAll('linearGradient stop')].map((n) => n.getAttribute('stop-color'))).toEqual(['#88df7d', '#82e07b', '#a9ee94']);
    expect(container.querySelector('linearGradient stop')?.getAttribute('stop-opacity')).toBeNull();
    expect(container.querySelector('.recharts-cartesian-grid line')?.getAttribute('stroke-dasharray')).toBeNull();
    expect(container.querySelector('.recharts-yAxis .recharts-cartesian-axis-tick-line')).toBeNull();
    expect(container.querySelector('.recharts-yAxis text')?.getAttribute('font-size')).toBe('14');
  });
  it('ComboChart defaults are unchanged (dashed grid, 12px ticks, tick lines)', () => {
    const { container } = render(<ComboChart data={data} xKey="d" xType="date" title="" ariaLabel="c" bars={bars} lines={lines} barGradient />);
    expect(container.querySelector('.recharts-cartesian-grid line')?.getAttribute('stroke-dasharray')).toBe('3 3');
    expect(container.querySelector('.recharts-yAxis .recharts-cartesian-axis-tick-line')).not.toBeNull();
    expect(container.querySelector('linearGradient stop')?.getAttribute('stop-opacity')).toBe('0.55');
  });
  it('AreaChart: areaFill is opaque, vertical grid on request', () => {
    const { container } = render(<AreaChart title="" ariaLabel="a" data={data} xKey="d" xType="date" series={{ key: 'e', label: 'E' }} areaFill={['#a2e99a', '#e4f9e0']} gridVertical gridStyle="solid" />);
    expect([...container.querySelectorAll('linearGradient stop')].map((n) => n.getAttribute('stop-color'))).toEqual(['#a2e99a', '#e4f9e0']);
    expect(container.querySelector('.recharts-cartesian-grid-vertical')).not.toBeNull();
    const d = render(<AreaChart title="" ariaLabel="a" data={data} xKey="d" xType="date" series={{ key: 'e', label: 'E' }} />);
    expect(d.container.querySelector('.recharts-cartesian-grid-vertical')).toBeNull();
  });
  it('DonutChart: fromTop angles, legend swatch size/colour, text colour', () => {
    const { getByTestId, container } = render(<DonutChart title="" ariaLabel="d" data={[{ name: 'A', value: 1, color: '#05953c', legendColor: '#329634' }, { name: 'B', value: 1 }]} legend="right" fromTop segmentStroke="none" legendSwatchSize={22} textColor="#000" center={{ value: '2' }} />);
    const sw = getByTestId('donut-legend').querySelector('li span[aria-hidden]') as HTMLElement;
    expect(sw.style.width).toBe('22px');
    expect(sw.style.background).toContain('rgb(50, 150, 52)');
    expect((getByTestId('donut-center').firstChild as HTMLElement).style.color).toBe('rgb(0, 0, 0)');
    expect(container.querySelector('.recharts-pie-sector path')?.getAttribute('stroke')).toBe('none');
  });
  it('tickSize alone keeps the default Y interval; yTickInterval is forwarded to both Y axes', () => {
    const ivs = (extra: object) => {
      render(<ComboChart data={data} xKey="d" xType="date" title="" ariaLabel="c" bars={[{ key: 'e', label: 'E' }]} lines={[{ key: 'p', label: 'P' }]} tickSize={14} {...extra} />);
      const chart = (globalThis as unknown as { __rcChild: React.ReactElement<{ children: unknown }> }).__rcChild;
      const kids = (Array.isArray(chart.props.children) ? chart.props.children : [chart.props.children]) as Array<{ type?: unknown; props?: { interval?: unknown } } | false>;
      return kids.filter((k) => k && k.type === YAxis).map((k) => (k as { props: { interval?: unknown } }).props.interval);
    };
    expect(ivs({})).toEqual([undefined, undefined]);
    expect(ivs({ yTickInterval: 0 })).toEqual([0, 0]);
    expect(ivs({ yTickInterval: 2 })).toEqual([2, 2]);
  });
  it('AreaChart honours axisTitleSize, yAxisTitleSize wins', () => {
    const t = (p: object) => render(<AreaChart title="" ariaLabel="a" data={data} xKey="d" xType="date" series={{ key: 'e', label: 'E' }} yAxisTitle="Y" {...p} />).container.querySelector('.recharts-yAxis .recharts-label')?.getAttribute('font-size');
    expect(t({ axisTitleSize: 13 })).toBe('13');
    expect(t({ axisTitleSize: 13, yAxisTitleSize: 15 })).toBe('15');
  });
});
