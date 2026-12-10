// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DashboardData } from '@dt/shared';

const h = vi.hoisted(() => ({ orgNow: vi.fn(), dashboard: vi.fn(), analysis: vi.fn(() => ({ isPending: false, mutate: vi.fn() })) }));
vi.mock('@/lib/api/hooks', () => ({ useOrgNow: h.orgNow, useDashboard: h.dashboard, useAnalysis: h.analysis, useIsDemoOrg: () => true }));
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => <a href={href} {...r}>{children}</a> }));

import DashboardPage from '@/app/(app)/dashboard/page';
import { ProductionCard, StatusCard } from './Panels';

const base = {
  today: '2025-01-20', simulated: false,
  kpis: { customers: 1, plants: 3, capacityMwp: 1, openIncidents: 0 }, previous: { kpis: { customers: 1, plants: 3, capacityMwp: 1, openIncidents: 0 }, totalEnergyMwh: 1, prAvgPercent: 1 },
  production: [], totalEnergyMwh: 0, plantStatus: { hoat_dong: 1, giam_hieu_suat: 1, su_co: 1 },
  plantStatusLabels: { hoat_dong: '99,9', giam_hieu_suat: '0,0', su_co: '0,1' }, authored: { plantStatusLabels: false, production: false, openIncidentsPrevious: false, aiSuggestion: false },
  recentAlerts: [], aiSuggestion: null, range: { from: '2025-01-13T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z', previousFrom: '2025-01-06T17:00:00.000Z' },
} as unknown as DashboardData;

vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('dashboard page', () => {
  it('shows an updating state and the data window label while the next range loads', () => {
    h.orgNow.mockReturnValue({ now: new Date('2025-01-20T05:45:00Z'), ready: true, error: false, refetch: vi.fn() });
    h.dashboard.mockReturnValue({ data: base, isLoading: false, isPlaceholderData: true, error: null, refetch: vi.fn() });
    render(<DashboardPage />);
    expect(screen.getByRole('status').textContent).toContain('Đang cập nhật');
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(screen.getAllByText('so với 7 ngày trước').length).toBeGreaterThan(0);
  });
  it('queries with the picker range and is idle when data is current', () => {
    h.orgNow.mockReturnValue({ now: new Date('2025-01-20T05:45:00Z'), ready: true, error: false, refetch: vi.fn() });
    h.dashboard.mockReturnValue({ data: base, isLoading: false, isPlaceholderData: false, error: null, refetch: vi.fn() });
    render(<DashboardPage />);
    expect(h.dashboard).toHaveBeenLastCalledWith({ from: '2025-01-13T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z' });
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('shows a retryable error when the org clock fails', () => {
    const refetch = vi.fn();
    h.orgNow.mockReturnValue({ now: null, ready: false, error: true, refetch });
    h.dashboard.mockReturnValue({ data: undefined, isLoading: true, isPlaceholderData: false, error: null, refetch: vi.fn() });
    render(<DashboardPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(refetch).toHaveBeenCalled();
  });
  it('non-authored donut computes labels: counts 1/1/1 sum to 100,0%', () => {
    const html = renderToStaticMarkup(<StatusCard data={base} simulated={false} />);
    const pcts = [...html.matchAll(/aria-label="[^"]*: \d+ \((\d+,\d)%\)"/g)].map((m) => Number(m[1]!.replace(',', '.')));
    expect(pcts).toHaveLength(3);
    
    expect(Math.round(pcts.reduce((a, b) => a + b, 0) * 10) / 10).toBe(100);
  });

  it('dashboard figures keep their accessible names without a visible caption', () => {
    const withRows = { ...base, production: [{ date: '2025-01-19', energyMwh: 55, prPercent: 80 }, { date: '2025-01-20', energyMwh: 56, prPercent: 81 }], totalEnergyMwh: 111 } as unknown as DashboardData;
    render(<><ProductionCard data={withRows} simulated={false} label="so với 7 ngày trước" /><StatusCard data={base} simulated={false} /></>);
    expect(screen.getByRole('figure', { name: 'Sản lượng điện 2 ngày' })).toBeTruthy();
    expect(screen.getByRole('figure', { name: 'Trạng thái công trình' })).toBeTruthy();
    expect(document.querySelector('figcaption')).toBeNull();
  });
});
