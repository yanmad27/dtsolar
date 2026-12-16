// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { ImpactMetric, ImpactMetrics } from '@dt/shared';

const period = { from: '2024-12-21T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z', days: 30 };
const m = (value: number | null, unit: ImpactMetric['unit'], source: ImpactMetric['source'] = 'measured', formula: string | null = null): ImpactMetric => ({ value, unit, source, period, formula });
let data: ImpactMetrics;
vi.mock('@/lib/api/hooks', () => ({
  useOrgNow: () => ({ now: new Date('2025-01-20T05:00:00Z'), ready: true, error: false, refetch: vi.fn() }),
  useImpactMetrics: () => ({ data, isLoading: false, isPlaceholderData: false, error: null, refetch: vi.fn() }),
}));
import ReportsPage from './page';

afterEach(cleanup);

describe('/reports', () => {
  it('shows vi-VN numbers, "mô phỏng" on non-measured metrics, formula and survey', () => {
    data = {
      period, sitesManaged: m(0, 'site'), simulatedSites: m(158, 'site', 'mock'), incidentsDetected: m(12, 'incident'), ticketsCompleted: m(3, 'ticket'),
      meanTimeToResolveHours: m(4.5, 'hour'), platformsReplaced: m(2, 'platform', 'estimated', 'số hãng'),
      staffHoursSaved: m(1234.5, 'hour', 'estimated', 'ngày × 0,1 giờ'), costSavedVnd: m(98760000, 'vnd', 'estimated', 'giờ × 80.000 ₫'),
      survey: [{ key: 'k', label: 'Quản lý nhiều nền tảng', value: 37, unit: 'percent', source: 'mock', sampleSize: 52 }],
    };
    render(<ReportsPage />);
    expect(screen.getAllByText('mô phỏng').length).toBe(5); // simulatedSites + 3 estimated + 1 survey row
    expect(screen.getByText('98.760.000 ₫')).toBeTruthy();
    expect(screen.getByText('1.234,5 giờ')).toBeTruthy();
    expect(screen.getByText('giờ × 80.000 ₫')).toBeTruthy();
    expect(screen.getByText('Cách tính')).toBeTruthy();
    expect(screen.getByText('Quản lý nhiều nền tảng')).toBeTruthy();
    expect(screen.getAllByText(/22\/12\/2024 – 20\/01\/2025/).length).toBeGreaterThan(0);
  });

  it('shows an honest empty state with no fabricated numbers', () => {
    data = {
      period, sitesManaged: m(0, 'site'), simulatedSites: m(0, 'site', 'mock'), incidentsDetected: m(0, 'incident'), ticketsCompleted: m(0, 'ticket'),
      meanTimeToResolveHours: m(null, 'hour'), platformsReplaced: m(0, 'platform', 'estimated', 'f'), staffHoursSaved: m(0, 'hour', 'estimated', 'f'), costSavedVnd: m(0, 'vnd', 'estimated', 'f'), survey: [],
    };
    render(<ReportsPage />);
    expect(screen.getAllByText('Chưa có dữ liệu').length).toBeGreaterThan(1);
    expect(screen.getByText('0 ₫')).toBeTruthy();
  });
});
