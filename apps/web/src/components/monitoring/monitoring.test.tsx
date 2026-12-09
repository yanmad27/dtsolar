// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import type { SiteDaySummaryDto, SiteEventDto } from '@dt/shared';
import { DayNavigator } from '@/core';
import { DayKpis, EventsCard, energyDelta, powerDelta, prDelta } from './DayView';

afterEach(cleanup);
const d = {
  power: { value: 61200, previous: 58400, delta: 2800, deltaPct: 4.8, authored: true },
  energy: { value: 405800, previous: 382109, delta: 23691, deltaPct: 6.2, authored: true, deltaLabel: 'so với hôm qua' },
  pr: { percent: 78.4, previousPercent: 77.1, deltaPoints: 1.3, authored: false },
  inverterTemp: { meanC: 52.6, maxC: 74, authored: false },
} as unknown as SiteDaySummaryDto;

describe('site monitoring day view', () => {
  it('renders KPI deltas with their own units and arrows', () => {
    render(<DayKpis d={d} demo />);
    expect(screen.getByText('61,2 MWp')).toBeTruthy();
    expect(screen.getByText('+2,8 MWp (+4,8%)')).toBeTruthy();
    expect(screen.getByText('+6,2%')).toBeTruthy();
    expect(screen.getByText('+1,3 điểm %')).toBeTruthy();
    expect(screen.getByText('Ổn định (trung bình)')).toBeTruthy();
    expect(screen.queryByText('mô phỏng')).toBeNull();
  });
  it('shows per-widget mô phỏng badges for non-demo orgs and ▼ for decreases', () => {
    render(<DayKpis d={d} demo={false} />);
    expect(screen.getAllByText('mô phỏng')).toHaveLength(4);
    expect(powerDelta({ ...d.power, delta: -1000 })?.trend).toBe('down');
    expect(energyDelta({ ...d.energy, deltaPct: null })).toBeNull();
    expect(prDelta({ ...d.pr, deltaPoints: null })).toBeNull();
  });
  it('day navigation steps whole days', () => {
    function H() { const [v, set] = useState('2025-01-20'); return <><DayNavigator value={v} onChange={set} today="2025-01-20" max="2025-01-20" /><output data-testid="v">{v}</output></>; }
    render(<H />);
    fireEvent.click(screen.getByLabelText('Ngày trước'));
    expect(screen.getByTestId('v').textContent).toBe('2025-01-19');
    fireEvent.click(screen.getByLabelText('Ngày sau'));
    expect(screen.getByTestId('v').textContent).toBe('2025-01-20');
    expect((screen.getByLabelText('Ngày sau') as HTMLButtonElement).disabled).toBe(true);
  });
  it('events card links to the full events list', () => {
    const ev = [{ at: '2025-01-20T05:36:00.000Z', type: 'stable', severity: 'ok', title: 'Hệ thống hoạt động ổn định', detail: 'x', authored: true }] as SiteEventDto[];
    render(<EventsCard siteId="1" events={ev} date="2025-01-19" />);
    expect(screen.getByText('Xem tất cả').closest('a')?.getAttribute('href')).toBe('/sites/1/monitoring/events?date=2025-01-19');
    expect(screen.getByText('12:36')).toBeTruthy();
  });
});
