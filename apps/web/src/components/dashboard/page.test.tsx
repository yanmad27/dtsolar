// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DashboardData } from '@dt/shared';

const h = vi.hoisted(() => ({ orgNow: vi.fn(), dashboard: vi.fn(), detectMutate: vi.fn(), analysis: vi.fn(() => ({ isPending: false, mutate: vi.fn() })) }));
vi.mock('@/lib/api/hooks', () => ({ useOrgNow: h.orgNow, useDashboard: h.dashboard, useRunAlertAnalysis: h.analysis, useAlertAnalyses: () => ({ data: undefined, isLoading: false }), useDetectSite: () => ({ isPending: false, isError: false, mutate: h.detectMutate }), useIsDemoOrg: () => true }));
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: { href: string; children: React.ReactNode }) => <a href={href} {...r}>{children}</a> }));
vi.mock('@/components/journey/SuggestionsList', () => ({ SuggestionsList: () => null }));

import DashboardPage from '@/app/(app)/dashboard/page';
import { HttpError } from '@/lib/api/client';
import { AiSuggestion, ProductionCard, StatusCard } from './Panels';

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

describe('AiSuggestion 409 recovery', () => {
  const withAi = { ...base, aiSuggestion: { alertId: '1', siteId: '1', headline: 'h', detail: 'd', recommendation: 'r' } } as unknown as DashboardData;
  it('shows the Vietnamese conflict message and re-runs detect then analysis', () => {
    const mutate = vi.fn();
    const analysis = { isPending: false, isError: true, error: new HttpError(409, 'Dữ liệu mô phỏng đã được tạo lại sau lần phát hiện này. Vui lòng chạy phát hiện lại rồi phân tích.'), mutate, data: undefined } as never;
    const detect = { isPending: false, isError: false, mutate: h.detectMutate } as never;
    render(<AiSuggestion data={withAi} analysis={analysis} detect={detect} />);
    expect(screen.getByRole('alert').textContent).toContain('Dữ liệu mô phỏng đã được tạo lại');
    fireEvent.click(screen.getByRole('button', { name: 'Chạy phát hiện lại' }));
    expect(h.detectMutate).toHaveBeenCalledWith('1', expect.objectContaining({ onSuccess: expect.any(Function) }));
    (h.detectMutate.mock.calls[0]![1] as { onSuccess: () => void }).onSuccess();
    expect(mutate).toHaveBeenCalledWith('1');
  });
  it('shows a plain retry message (no detect button) for other errors', () => {
    const analysis = { isPending: false, isError: true, error: new HttpError(500, 'x'), mutate: vi.fn(), data: undefined } as never;
    render(<AiSuggestion data={withAi} analysis={analysis} />);
    expect(screen.getByRole('alert').textContent).toContain('Không chạy được phân tích');
    expect(screen.queryByRole('button', { name: 'Chạy phát hiện lại' })).toBeNull();
  });
});

describe('AiSuggestion existing analysis', () => {
  const withAi = { ...base, aiSuggestion: { alertId: '1', siteId: '1', headline: 'h', detail: 'd', recommendation: 'r' } } as unknown as DashboardData;
  const existing = { cause: 'Bụi bẩn trên tấm pin', confidencePct: 86, recommendedActions: ['Vệ sinh tấm pin'] } as never;
  it('shows the latest analysis without posting; only the explicit re-run posts', () => {
    const mutate = vi.fn();
    render(<AiSuggestion data={withAi} analysis={{ isPending: false, isError: false, mutate, data: undefined } as never} existing={existing} />);
    expect(screen.getByText(/Bụi bẩn trên tấm pin \(86%\)/)).toBeTruthy();
    expect(mutate).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Phân tích nguyên nhân' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Phân tích lại' }));
    expect(mutate).toHaveBeenCalledWith('1');
  });
  it('offers the first analysis when none exists', () => {
    const mutate = vi.fn();
    render(<AiSuggestion data={withAi} analysis={{ isPending: false, isError: false, mutate, data: undefined } as never} />);
    fireEvent.click(screen.getByRole('button', { name: 'Phân tích nguyên nhân' }));
    expect(mutate).toHaveBeenCalledWith('1');
  });
  it('"Xem công trình →" goes to the công trình page, not the monitoring page', () => {
    render(<AiSuggestion data={withAi} analysis={{ isPending: false, isError: false, mutate: vi.fn(), data: undefined } as never} />);
    expect(screen.getByRole('link', { name: 'Xem công trình →' }).getAttribute('href')).toBe('/projects/1');
  });
  it('ignores a mutation result for another alert', () => {
    const other = { alertId: '9', cause: 'Alert khác', confidencePct: 50, recommendedActions: [] };
    render(<AiSuggestion data={withAi} analysis={{ isPending: false, isError: false, mutate: vi.fn(), data: other } as never} existing={existing} />);
    expect(screen.queryByText(/Alert khác/)).toBeNull();
    expect(screen.getByText(/Bụi bẩn trên tấm pin \(86%\)/)).toBeTruthy();
  });
  it('keeps the existing analysis visible when a re-run fails', () => {
    const analysis = { isPending: false, isError: true, error: new HttpError(500, 'x'), mutate: vi.fn(), data: undefined } as never;
    render(<AiSuggestion data={withAi} analysis={analysis} existing={existing} />);
    expect(screen.getByRole('alert').textContent).toContain('Không chạy được phân tích');
    expect(screen.getByText(/Bụi bẩn trên tấm pin \(86%\)/)).toBeTruthy();
  });
  it('dashboard page wires the invalidating run hook', () => {
    h.orgNow.mockReturnValue({ now: new Date('2025-01-20T05:45:00Z'), ready: true, error: false, refetch: vi.fn() });
    h.dashboard.mockReturnValue({ data: withAi, isLoading: false, isPlaceholderData: false, error: null, refetch: vi.fn() });
    render(<DashboardPage />);
    expect(h.analysis).toHaveBeenCalled();
  });
});
