// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import type { SiteDaySummaryDto, SiteEventDto } from '@dt/shared';
import { DayNavigator } from '@/core';
import { SiteHeaderCard } from './SiteHeaderCard';
vi.mock('@/lib/api/auth', () => ({ useAuth: () => ({ user: { permissions: ['alerts:read'] } }) }));
import { DayKpis, DevicesCard, deviceColumnsFor, EventsCard, eventItems, energyDelta, powerDelta, prDelta, dayTipFormat } from './DayView';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(cleanup);
const d = {
  simulated: true,
  capacityKwp: { value: 86240, authored: true },
  power: { value: 61200, previous: 58400, delta: 2800, deltaPct: 4.8, authored: true },
  energy: { value: 405800, previous: 382109, delta: 23691, deltaPct: 6.2, authored: true, deltaLabel: 'so với hôm qua' },
  pr: { percent: 78.4, previousPercent: 77.1, deltaPoints: 1.3, authored: false },
  inverterTemp: { meanC: 52.6, maxC: 74, authored: false },
} as unknown as SiteDaySummaryDto;

describe('site monitoring day view', () => {
  it('tooltip formatter: numeric PR reads 78,4 %, a missing PR keeps the dash', () => {
    const f = dayTipFormat('MWp');
    expect(f(78.4, 'PR')).toBe('PR: 78,4 %');
    expect(f(61.2, 'Công suất')).toBe('Công suất: 61,2 MWp');
    expect(f(null, 'PR')).toBe('PR: – %');
    expect(f(undefined, 'PR')).toBe('PR: – %');
  });
  it('renders KPI deltas with their own units and arrows', () => {
    render(<DayKpis d={d} demo />);
    expect(screen.getByText('61,2 MWp')).toBeTruthy();
    expect(screen.getByText('+2,8 MWp (+4,8%)')).toBeTruthy();
    expect(screen.getByText('+6,2%')).toBeTruthy();
    expect(screen.getByText('+1,3 điểm %')).toBeTruthy();
    expect(screen.getByText('Ổn định (trung bình)')).toBeTruthy();
    expect(screen.queryByText('mô phỏng')).toBeNull();
  });
  it('today keeps the live labels; a past day relabels energy and notes the power tile (#362)', () => {
    const { unmount } = render(<DayKpis d={{ ...d, today: '2026-05-10' }} demo date="2026-05-10" />);
    expect(screen.getByText('Sản lượng hôm nay')).toBeTruthy();
    expect(screen.getByText('61,2 MWp')).toBeTruthy();
    expect(screen.queryByText('Chỉ áp dụng cho hôm nay')).toBeNull();
    unmount();
    render(<DayKpis d={{ ...d, today: '2026-05-10' }} demo date="2026-05-09" />);
    expect(screen.getByText('Sản lượng ngày 09/05')).toBeTruthy();
    expect(screen.queryByText('Sản lượng hôm nay')).toBeNull();
    expect(screen.getByText('Chỉ áp dụng cho hôm nay')).toBeTruthy();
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

describe('error states and connection chip', () => {
  it('events card shows error with retry instead of an empty list', () => {
    const retry = vi.fn();
    render(<EventsCard siteId="1" events={[]} date="" error onRetry={retry} />);
    expect(screen.queryByText('Chưa có sự kiện')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Thử lại/ }));
    expect(retry).toHaveBeenCalled();
  });
  it('devices card shows error with retry instead of "Chưa có inverter"', () => {
    const retry = vi.fn();
    render(<DevicesCard siteId="1" devices={[]} total={0} loading={false} error onRetry={retry} />);
    expect(screen.queryByText('Chưa có inverter.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Thử lại/ }));
    expect(retry).toHaveBeenCalled();
  });
  const site = { id: '1', name: 'A', province: null, connectorVendor: null };
  it('renders the explicit connection status, and omits the chip without one', () => {
    const { rerender } = render(<SiteHeaderCard site={site} capacityKwp={1000} connection="mat_ket_noi" />);
    expect(screen.getByText('Mất kết nối')).toBeTruthy();
    rerender(<SiteHeaderCard site={site} capacityKwp={1000} connection="da_ket_noi" />);
    expect(screen.getByText('Đang kết nối')).toBeTruthy();
    rerender(<SiteHeaderCard site={site} capacityKwp={1000} />);
    expect(screen.queryByText(/kết nối/)).toBeNull();
  });

  it('boxes the newest event and every warning/critical; info and older ok are unboxed', () => {
    const ev = (severity: string, i: number) => ({ at: `2025-01-20T0${i}:00:00Z`, type: 't', title: `E${i}`, detail: 'x', severity }) as unknown as SiteEventDto;
    const boxed = (list: SiteEventDto[]) => eventItems(list).map((it) => {
      const { container } = render(<>{it.title}</>);
      const v = container.querySelector('[data-boxed]')?.getAttribute('data-boxed');
      cleanup();
      return v === 'true';
    });
    expect(boxed([ev('ok', 4), ev('warning', 3), ev('info', 2), ev('ok', 1)])).toEqual([true, true, false, false]);
    expect(boxed([ev('ok', 4), ev('info', 3), ev('warning', 1)])).toEqual([true, false, true]);
  });
});

describe('small sites and multi-vendor (#151, #153)', () => {
  it('shows kW / kWh KPIs below 1 MWp', () => {
    const small = { ...d, capacityKwp: { value: 200, authored: false }, power: { ...d.power, value: 150.5, delta: -12.3, deltaPct: -7.6 }, energy: { ...d.energy, value: 820 } } as unknown as SiteDaySummaryDto;
    render(<DayKpis d={small} demo />);
    expect(screen.getByText('150,5 kW')).toBeTruthy();
    expect(screen.getByText('820,0 kWh')).toBeTruthy();
    expect(screen.getByText('−12,3 kW (−7,6%)')).toBeTruthy();
  });
  const dev = (id: string, vendor: 'huawei_fusionsolar' | 'growatt') => ({ id, code: `INV-0${id}`, label: `INV-0${id} (String ${id})`, serial: id, model: null, vendor, health: 'healthy', voltageV: 1, currentA: 1, temperatureC: 1, powerKw: 1, sampleAt: null }) as never;
  it('adds a "Hãng" column only for multi-vendor device lists (design 06 stays unchanged)', () => {
    expect(deviceColumnsFor([dev('1', 'huawei_fusionsolar'), dev('2', 'huawei_fusionsolar')]).map((c) => c.header)).not.toContain('Hãng');
    expect(deviceColumnsFor([dev('1', 'huawei_fusionsolar'), dev('2', 'growatt')]).map((c) => c.header)).toContain('Hãng');
  });
  it('lists every vendor in the site header', () => {
    render(<SiteHeaderCard site={{ id: '1', name: 'X', province: null, connectorVendor: 'huawei_fusionsolar' }} capacityKwp={200} vendors={['huawei_fusionsolar', 'growatt']} />);
    expect(screen.getByText('Inverter: Huawei, Growatt')).toBeTruthy();
  });
});

describe('KpiCard value sizing', () => {
  it('caps the value at 32px, scales with the card, clips only the value and lets the delta wrap', async () => {
    const { KpiCard } = await import('./KpiCard');
    const { container } = render(<KpiCard label="Sản lượng hôm nay" value="12.345,6 MWh" icon={null} tone="blue" delta={{ trend: 'up', text: '+1.234,5 MWp (+123,4%)' }} />);
    const value = screen.getByText('12.345,6 MWh');
    expect(value.getAttribute('style')).toContain('min(32px, 13.6cqw)');
    expect(value.getAttribute('title')).toBe('12.345,6 MWh');
    expect(value.className).toContain('overflow-hidden');
    expect(value.className).toContain('whitespace-nowrap');
    expect(container.firstElementChild?.className).toContain('@container');
    expect(container.firstElementChild?.className).not.toContain('overflow-hidden');
    const delta = container.querySelector('[data-delta]');
    // The delta wraps at every width (no nowrap at any container threshold); its row borrows the card's right padding so real 1448 deltas stay on one line.
    expect(delta?.className).not.toMatch(/whitespace-nowrap/);
    expect(delta?.parentElement?.className).toContain('-mr-[15px]');
  });
});

describe('fmtEnergyU (small sites)', () => {
  it('stays in kWh below 1.000 and switches to MWh from 1.000 (4, 5 and 6 digit days)', async () => {
    const { fmtEnergyU } = await import('./format');
    const nbsp = (t: string) => t.replace(/\u00a0/g, ' ');
    expect(nbsp(fmtEnergyU(999.94, true))).toBe('999,9 kWh');
    expect(nbsp(fmtEnergyU(1000, true))).toBe('1,00 MWh');
    expect(nbsp(fmtEnergyU(1041.3, true))).toBe('1,04 MWh');
    expect(nbsp(fmtEnergyU(12345, true))).toBe('12,35 MWh');
    expect(nbsp(fmtEnergyU(123456, true))).toBe('123,46 MWh');
    expect(nbsp(fmtEnergyU(1041.3, false))).toBe('1,0 MWh');
    expect(fmtEnergyU(null, true)).toBe('—');
  });
});
