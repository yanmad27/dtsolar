// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Checklist, DateRangePicker, DayNavigator, DatePickerCalendar, SegmentedControl, Select, Textarea, presetValue, rangeValueLabel, type DateRangeValue } from '@/core';

afterEach(cleanup);
// 20/01/2025 10:00 Vietnam time
const NOW = new Date('2025-01-20T03:00:00Z');

describe('DateRangePicker', () => {
  it('resolves presets against the org now', () => {
    expect(rangeValueLabel(presetValue('7d', NOW))).toBe('7 ngày qua (14/01/2025 – 20/01/2025)');
    expect(rangeValueLabel(presetValue('30d', NOW))).toBe('30 ngày qua (22/12/2024 – 20/01/2025)');
  });
  it('renders the face and picks a preset', () => {
    const onChange = vi.fn();
    render(<DateRangePicker now={NOW} value={presetValue('7d', NOW)} onChange={onChange} />);
    const face = screen.getByRole('button', { name: /7 ngày qua \(14\/01\/2025 – 20\/01\/2025\)/ });
    fireEvent.click(face);
    fireEvent.click(screen.getByText('30 ngày qua'));
    expect(onChange.mock.calls[0][0]).toEqual({ preset: '30d', from: '2024-12-22', to: '2025-01-20' });
  });
  it('custom range: inclusive end, exclusive api end, swapped when reversed', () => {
    const onChange = vi.fn();
    render(<DateRangePicker now={NOW} value={presetValue('7d', NOW)} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /7 ngày qua/ }));
    fireEvent.click(screen.getByLabelText('18/01/2025'));
    fireEvent.click(screen.getByLabelText('15/01/2025'));
    const [v, api] = onChange.mock.calls[0] as [DateRangeValue, { from: string; to: string }];
    expect(v).toEqual({ preset: 'custom', from: '2025-01-15', to: '2025-01-18' });
    expect(api).toEqual({ from: '2025-01-14T17:00:00.000Z', to: '2025-01-18T17:00:00.000Z' });
  });
  it('disables presets without an org now', () => {
    render(<DateRangePicker now={null} value={{ preset: 'custom', from: '2025-01-01', to: '2025-01-02' }} onChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Tùy chọn/ }));
    expect((screen.getByText('7 ngày qua') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('DatePickerCalendar keyboard', () => {
  it('moves by day/week/month and selects with Enter-click', () => {
    const onSelect = vi.fn();
    render(<DatePickerCalendar value="2025-01-31" onSelect={onSelect} />);
    const grid = screen.getByRole('grid');
    const focused = () => document.activeElement?.getAttribute('data-date');
    fireEvent.keyDown(grid, { key: 'ArrowRight' });
    expect(focused()).toBe('2025-02-01');
    fireEvent.keyDown(grid, { key: 'ArrowDown' });
    expect(focused()).toBe('2025-02-08');
    fireEvent.keyDown(grid, { key: 'PageDown' });
    expect(focused()).toBe('2025-03-08');
    fireEvent.keyDown(grid, { key: 'Home' });
    expect(focused()).toBe('2025-03-03');
    fireEvent.keyDown(grid, { key: 'End' });
    expect(focused()).toBe('2025-03-09');
    fireEvent.click(document.activeElement as HTMLElement);
    expect(onSelect).toHaveBeenCalledWith('2025-03-09');
  });
  it('only the focused day is tabbable and min/max disable days', () => {
    render(<DatePickerCalendar value="2025-01-15" min="2025-01-10" onSelect={() => {}} />);
    expect(document.querySelectorAll('[data-date][tabindex="0"]').length).toBe(1);
    expect((screen.getByLabelText('09/01/2025') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('DayNavigator', () => {
  it('steps across month end and opens a calendar', () => {
    const Host = () => { const [d, setD] = useState('2025-01-31'); return <><DayNavigator value={d} onChange={setD} /><output>{d}</output></>; };
    render(<Host />);
    fireEvent.click(screen.getByLabelText('Ngày sau'));
    expect(screen.getByText('2025-02-01')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Ngày trước'));
    fireEvent.click(screen.getByLabelText('Ngày trước'));
    expect(screen.getByText('2025-01-30')).toBeTruthy();
    fireEvent.click(screen.getByText(/Ngày 30\/01\/2025/));
    fireEvent.click(screen.getByLabelText('05/01/2025'));
    expect(screen.getByText('2025-01-05')).toBeTruthy();
  });
});

describe('Select', () => {
  it('inline label is the accessible name; leading icon variant keeps its label', () => {
    render(<><Select id="a" label="Trạng thái" inlineLabel options={[{ value: 'x', label: 'X' }]} placeholder="Tất cả" /><Select id="b" label="Loại" leadingIcon={<i />} options={[]} /></>);
    expect(screen.getByLabelText('Trạng thái:')).toBeTruthy();
    expect(screen.getByLabelText('Loại')).toBeTruthy();
  });
});

describe('Textarea counter', () => {
  it('counts and flags overflow', () => {
    render(<Textarea id="t" label="Ghi chú" limit={5} />);
    const ta = screen.getByLabelText('Ghi chú');
    expect(screen.getByText('0/5')).toBeTruthy();
    fireEvent.change(ta, { target: { value: 'abc' } });
    expect(screen.getByText('3/5').className).not.toContain('sev-high');
    fireEvent.change(ta, { target: { value: 'abcdefg' } });
    expect(screen.getByText('7/5').className).toContain('sev-high');
    expect(ta.getAttribute('aria-invalid')).toBe('true');
  });
  it('without limit renders no counter', () => {
    render(<Textarea id="t" label="Ghi chú" />);
    expect(screen.queryByText(/\/\d+/)).toBeNull();
  });
});

describe('Checklist', () => {
  it('shows progress and reports toggles', () => {
    const onChange = vi.fn();
    const items = [{ id: 'a', label: 'A', checked: true }, { id: 'b', label: 'B', checked: false }];
    render(<Checklist title="Checklist công việc" items={items} onChange={onChange} />);
    expect(screen.getByText('(1/2)')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('B'));
    expect(onChange).toHaveBeenCalledWith('b', true, [items[0], { ...items[1], checked: true }]);
  });
});

describe('SegmentedControl', () => {
  it('is a radiogroup with arrow-key selection', () => {
    const onChange = vi.fn();
    render(<SegmentedControl label="Chế độ xem" value="kanban" onChange={onChange} options={[{ value: 'kanban', label: 'Bảng Kanban' }, { value: 'list', label: 'Danh sách' }]} />);
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1]);
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith('list');
    fireEvent.keyDown(radios[0], { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith('list'); // wraps
  });
});

describe('review fixes', () => {
  const focused = () => document.activeElement?.getAttribute('data-date');
  it('click moves the roving focus', () => {
    render(<DatePickerCalendar value="2025-01-15" onSelect={() => {}} />);
    const d = screen.getByLabelText('20/01/2025');
    fireEvent.click(d);
    expect(d.tabIndex).toBe(0);
    d.focus();
    fireEvent.keyDown(screen.getByRole('grid'), { key: 'ArrowRight' });
    expect(focused()).toBe('2025-01-21');
  });
  it('bounds: anchor clamped, month buttons disabled, tab stop stays enabled', () => {
    render(<DatePickerCalendar value="2025-01-15" min="2025-01-10" max="2025-01-20" onSelect={() => {}} />);
    expect((screen.getByLabelText('Tháng trước') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText('Tháng sau') as HTMLButtonElement).disabled).toBe(true);
    const stop = document.querySelector('[data-date][tabindex="0"]') as HTMLButtonElement;
    expect(stop.disabled).toBe(false);
    cleanup();
    render(<DatePickerCalendar value="2025-03-01" max="2025-01-20" onSelect={() => {}} />);
    expect((document.querySelector('[data-date][tabindex="0"]') as HTMLButtonElement).dataset.date).toBe('2025-01-20');
    cleanup();
    render(<DatePickerCalendar value="2025-02-15" min="2025-01-10" onSelect={() => {}} />);
    fireEvent.click(screen.getByLabelText('Tháng trước'));
    fireEvent.click(screen.getByLabelText('Tháng trước'));
    expect((document.querySelector('[data-date][tabindex="0"]') as HTMLButtonElement).disabled).toBe(false);
  });
  it('leap year and year rollover', () => {
    render(<DatePickerCalendar value="2024-02-28" onSelect={() => {}} />);
    const grid = screen.getByRole('grid');
    fireEvent.keyDown(grid, { key: 'ArrowRight' });
    expect(focused()).toBe('2024-02-29');
    fireEvent.keyDown(grid, { key: 'ArrowRight' });
    expect(focused()).toBe('2024-03-01');
    cleanup();
    render(<DatePickerCalendar value="2024-12-31" onSelect={() => {}} />);
    fireEvent.keyDown(screen.getByRole('grid'), { key: 'ArrowRight' });
    expect(focused()).toBe('2025-01-01');
    fireEvent.keyDown(screen.getByRole('grid'), { key: 'PageUp' });
    expect(focused()).toBe('2024-12-01');
  });
  it('Enter/Space activate via user-event; focus returns to trigger', async () => {
    const user = userEvent.setup();
    const Host = () => { const [d, setD] = useState('2025-01-31'); return <><DayNavigator value={d} onChange={setD} /><output>{d}</output></>; };
    render(<Host />);
    const trig = screen.getByText(/Ngày 31\/01\/2025/);
    await user.click(trig);
    await user.keyboard('{ArrowLeft}{Enter}');
    expect(screen.getByText('2025-01-30')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByText(/Ngày 30\/01\/2025/).closest('button'));
    await user.click(screen.getByText(/Ngày 30\/01\/2025/));
    await user.keyboard('{ArrowLeft} ');
    expect(screen.getByText('2025-01-29')).toBeTruthy();
    await user.click(screen.getByText(/Ngày 29\/01\/2025/));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('grid')).toBeNull();
    expect(document.activeElement).toBe(screen.getByText(/Ngày 29\/01\/2025/).closest('button'));
  });
  it('checklists with overlapping item ids keep distinct DOM ids', () => {
    const it1 = [{ id: 'a', label: 'Một', checked: false }], it2 = [{ id: 'a', label: 'Hai', checked: false }];
    render(<><Checklist items={it1} /><Checklist items={it2} /></>);
    expect((screen.getByLabelText('Hai') as HTMLInputElement).id).not.toBe((screen.getByLabelText('Một') as HTMLInputElement).id);
  });
  it('segmented control follows controlled value', () => {
    const o = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }];
    const { rerender } = render(<SegmentedControl label="x" value="a" onChange={() => {}} options={o} />);
    rerender(<SegmentedControl label="x" value="b" onChange={() => {}} options={o} />);
    expect(screen.getAllByRole('radio').map((r) => [r.getAttribute('aria-checked'), r.tabIndex])).toEqual([['false', -1], ['true', 0]]);
  });
});

describe('review round 3', () => {
  it('Tab past the last focusable closes the DateRangePicker popover', async () => {
    const user = userEvent.setup();
    render(<DateRangePicker now={NOW} value={presetValue('7d', NOW)} onChange={() => {}} />);
    await user.click(screen.getByRole('button', { name: /7 ngày qua/ }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    await user.tab();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('Shift+Tab from the first focusable closes it', async () => {
    const user = userEvent.setup();
    render(<DateRangePicker now={NOW} value={presetValue('7d', NOW)} onChange={() => {}} />);
    await user.click(screen.getByRole('button', { name: /7 ngày qua/ }));
    (screen.getByText('7 ngày qua', { selector: 'button[aria-pressed]' }) as HTMLElement).focus();
    await user.tab({ shift: true });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('PageUp/PageDown clamp at min and max', () => {
    render(<DatePickerCalendar value="2025-01-15" min="2025-01-10" max="2025-02-20" onSelect={() => {}} />);
    const grid = screen.getByRole('grid');
    const focused = () => document.activeElement?.getAttribute('data-date');
    fireEvent.keyDown(grid, { key: 'PageUp' });
    expect(focused()).toBe('2025-01-10');
    fireEvent.keyDown(grid, { key: 'PageDown' });
    expect(focused()).toBe('2025-02-10');
    fireEvent.keyDown(grid, { key: 'PageDown' });
    expect(focused()).toBe('2025-02-20');
  });
});
