// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PeriodNavigator, stepPeriod } from './PeriodNavigator';

afterEach(cleanup);

describe('PeriodNavigator', () => {
  it('labels the month and the year', () => {
    render(<PeriodNavigator value="2025-01-20" range="month" onChange={vi.fn()} />);
    expect(screen.getByText('Tháng 01/2025')).toBeTruthy();
    cleanup();
    render(<PeriodNavigator value="2025-01-20" range="year" onChange={vi.fn()} />);
    expect(screen.getByText('Năm 2025')).toBeTruthy();
  });
  it('steps by one month or year to the first day, across the year boundary', () => {
    expect(stepPeriod('2025-01-20', 'month', -1)).toBe('2024-12-01');
    expect(stepPeriod('2024-12-31', 'month', 1)).toBe('2025-01-01');
    expect(stepPeriod('2025-03-31', 'month', -1)).toBe('2025-02-01');
    expect(stepPeriod('2025-06-15', 'year', -1)).toBe('2024-01-01');
    const onChange = vi.fn();
    render(<PeriodNavigator value="2024-12-10" range="month" onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Tháng sau'));
    fireEvent.click(screen.getByLabelText('Tháng trước'));
    expect(onChange.mock.calls).toEqual([['2025-01-01'], ['2024-11-01']]);
  });
  it('disables next in the period containing today, enables it before', () => {
    render(<PeriodNavigator value="2025-01-01" range="month" today="2025-01-20" onChange={vi.fn()} />);
    expect((screen.getByLabelText('Tháng sau') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByLabelText('Tháng trước') as HTMLButtonElement).disabled).toBe(false);
    cleanup();
    render(<PeriodNavigator value="2024-12-01" range="month" today="2025-01-20" onChange={vi.fn()} />);
    expect((screen.getByLabelText('Tháng sau') as HTMLButtonElement).disabled).toBe(false);
    cleanup();
    render(<PeriodNavigator value="2025-01-20" range="year" today="2025-01-20" onChange={vi.fn()} />);
    expect((screen.getByLabelText('Năm sau') as HTMLButtonElement).disabled).toBe(true);
  });
});
