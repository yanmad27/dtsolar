// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup as html } from 'react-dom/server';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { AreaChart, Card, DatePicker, PageHeader, Select, Timeline, scale, yTicks } from '@/core';

afterEach(cleanup);

describe('design scale (#122)', () => {
  it('exposes the measured metrics', () => {
    expect(scale.pageTitle).toBe(32);
    expect(scale.sidebarPitch).toBe(52);
  });
  it('PageHeader uses the page-title token', () => {
    expect(html(<PageHeader title="X" />)).toContain('var(--text-page-title)');
  });
  it('Card headerDivider adds a divider only when asked', () => {
    expect(html(<Card title="A" headerDivider>x</Card>)).toContain('border-b');
    expect(html(<Card title="A">x</Card>)).not.toContain('border-b');
  });
  it('DatePicker leadingIcon and in-field trigger', () => {
    const out = html(<DatePicker id="d" label="Ngày" value="" onChange={() => {}} leadingIcon={<svg data-i />} triggerInField />);
    expect(out).toContain('data-i');
    expect(out).toContain('pl-9');
    expect(out).toContain('absolute inset-y-0 right-2');
    expect(html(<DatePicker id="d" label="Ngày" value="" onChange={() => {}} />)).not.toContain('pl-9');
  });
  it('Select renderValue shows custom value', () => {
    const out = html(<Select id="s" label="TT" value="on" onChange={() => {}} options={[{ value: 'on', label: 'Đã kết nối' }]} renderValue={(o) => <b className="pill">● {o?.label}</b>} />);
    expect(out).toContain('pill');
    expect(out).toContain('● Đã kết nối');
  });
  it('yTicks steps from 0', () => {
    expect(yTicks(73, 10)).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80]);
  });
  it('yTicks guards bad input and caps the count', () => {
    expect(yTicks(20, 0)).toEqual([0]);
    expect(yTicks(20, -10)).toEqual([0]);
    expect(yTicks(Infinity, 10)).toEqual([0]);
    expect(yTicks(0, 10)).toEqual([0]);
    expect(yTicks(-5, 10)).toEqual([0]);
    const big = yTicks(1e12, 10);
    expect(big.length).toBeLessThanOrEqual(51);
    expect(big[big.length - 1]).toBeGreaterThanOrEqual(1e12);
  });
  it('uncontrolled Select renderValue follows the selection', () => {
    const { getByRole, getByTestId } = render(<Select id="u" label="TT" defaultValue="a" options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} renderValue={(o) => <i>{o?.label}</i>} />);
    expect(getByTestId('select-value').textContent).toBe('A');
    expect(getByTestId('select-value').getAttribute('aria-hidden')).toBe('true');
    fireEvent.change(getByRole('combobox'), { target: { value: 'b' } });
    expect(getByTestId('select-value').textContent).toBe('B');
  });
  it('uncontrolled Select without defaultValue shows the picked option', () => {
    const { getByRole, getByTestId } = render(<Select id="n" label="TT" options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} renderValue={(o) => <i>{o?.label ?? 'trống'}</i>} />);
    expect(getByTestId('select-value').textContent).toBe('trống');
    fireEvent.change(getByRole('combobox'), { target: { value: 'b' } });
    expect(getByTestId('select-value').textContent).toBe('B');
  });
  it('Select with placeholder={false} seeds the first option', () => {
    const { getByTestId } = render(<Select id="p" label="TT" placeholder={false} options={[{ value: 'a', label: 'A' }]} renderValue={(o) => <i>{o?.label}</i>} />);
    expect(getByTestId('select-value').textContent).toBe('A');
  });
  it('AreaChart accepts step and tooltipAbove', () => {
    expect(html(<AreaChart title="t" xKey="h" data={[{ h: '1', v: 3 }]} series={{ key: 'v', label: 'v' }} yTickStep={10} tooltipAbove />)).toContain('aria-label="t"');
  });
  it('Timeline ringDots renders hollow ring dots', () => {
    const items = [{ date: '1', title: 'a', tone: 'success' as const }];
    expect(html(<Timeline items={items} ringDots />)).toContain('border-brand-600');
    expect(html(<Timeline items={items} />)).not.toContain('data-ring');
  });
});
