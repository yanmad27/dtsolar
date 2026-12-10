// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DashboardData } from '@dt/shared';
import { toApiRange } from '@/core';
import { KpiRow } from './KpiRow';
import { ProductionCard, RecentAlerts, StatusCard } from './Panels';

const data = {
  today: '2025-01-20', simulated: true,
  kpis: { customers: 126, plants: 158, capacityMwp: 86.24, openIncidents: 7 },
  previous: { kpis: { customers: 121, plants: 155, capacityMwp: 83.44, openIncidents: 11 }, totalEnergyMwh: 382.1, prAvgPercent: 80 },
  production: [{ date: '2025-01-14', energyMwh: 52.1, prPercent: 85.4 }], totalEnergyMwh: 405.8, totalEnergyDeltaPct: -6.2,
  plantStatus: { hoat_dong: 130, giam_hieu_suat: 20, su_co: 8 }, plantStatusLabels: { hoat_dong: '82,3', giam_hieu_suat: '12,7', su_co: '5,0' },
  recentAlerts: [{ id: '9', plantId: '1', plantName: 'NM ĐMT Long An 1', severity: 'cao', title: 't', description: 'd', occurredAt: '2025-01-20T02:24:00Z', status: 'mo' }],
  aiSuggestion: null,
} as unknown as DashboardData;

describe('dashboard', () => {
  it('range → API query params (to exclusive)', () => {
    expect(toApiRange({ from: '2025-01-14', to: '2025-01-20' })).toEqual({ from: '2025-01-13T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z' });
  });
  it('KPI deltas: ▲ green, open incidents ▼ is good (green), unit on capacity', () => {
    const h = renderToStaticMarkup(<KpiRow data={data} simulated={false} label="so với 7 ngày trước" />);
    expect(h).toContain('+5 (+4,1%)');
    expect(h).toContain('+2,80 MWp (+3,4%)');
    expect(h).toContain('−4 (−36,4%)');
    expect(h.match(/data-delta="up"/g)).toHaveLength(3);
    expect(h.match(/data-delta="down"/g)).toHaveLength(1);
    expect(h).toMatch(/text-brand-700[^"]*"[^>]*data-delta="down"/);
  });
  it('production delta ▼ is red', () => {
    const h = renderToStaticMarkup(<ProductionCard data={data} simulated={false} label="so với 7 ngày trước" />);
    expect(h).toContain('405,8 MWh');
    expect(h).toMatch(/text-sev-high[^>]*data-delta="down"/);
  });
  it('the PR line stops at the last complete day: the partial current day is not plotted unless the series is authored (#158)', () => {
    const two = { ...data, production: [{ date: '2025-01-19', energyMwh: 60.1, prPercent: 85.4 }, { date: '2025-01-20', energyMwh: 3.2, prPercent: 70.1 }] } as DashboardData;
    const live = renderToStaticMarkup(<ProductionCard data={two} simulated={false} label="x" />);
    expect(live).toContain('85,4');
    expect(live).not.toContain('70,1');
    expect(renderToStaticMarkup(<ProductionCard data={{ ...two, authored: { production: true } } as DashboardData} simulated={false} label="x" />)).toContain('70,1');
  });
  it('donut centre and legend count + %', () => {
    const h = renderToStaticMarkup(<StatusCard data={{ ...data, authored: { plantStatusLabels: true } } as DashboardData} simulated={false} />);
    expect(h).toContain('158');
    expect(h).toContain('130 (82,3%)');
    expect(h).toContain('8 (5,0%)');
  });
  it('recent alerts link to /alerts-analysis', () => {
    const h = renderToStaticMarkup(<RecentAlerts data={data} simulated={false} />);
    expect(h).toContain('href="/alerts-analysis"');
    expect(h).toContain('Xem tất cả');
  });
  it('chart figures keep an accessible name without a visible subtitle', () => {
    const el = document.createElement('div');
    el.innerHTML = renderToStaticMarkup(<><ProductionCard data={data} simulated={false} label="so với 7 ngày trước" /><StatusCard data={data} simulated={false} /></>);
    const prod = el.querySelector('[role="group"][aria-label="Sản lượng điện 1 ngày"]');
    const status = el.querySelector('[role="group"][aria-label="Trạng thái công trình"]');
    expect(prod?.querySelector('figure')).not.toBeNull();
    expect(status?.querySelector('figure')).not.toBeNull();
    expect(el.querySelector('figcaption')).toBeNull();
  });
});
