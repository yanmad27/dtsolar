import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { bearer, loginToken } from './helpers';

loadEnv();
/* eslint-disable @typescript-eslint/no-explicit-any */
let app: INestApplication;
let http: ReturnType<typeof request>;
let token: string;
let la1: string;
const get = async (path: string): Promise<any> => (await http.get(`/api/v1${path}`).set(bearer(token)).expect(200)).body;

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  const ds = app.get(DataSource);
  await runSeed(ds);
  http = request(app.getHttpServer());
  token = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
  la1 = String((await ds.query("SELECT id FROM sites WHERE slug = 'long-an-1'"))[0].id);
});
afterAll(async () => { await app.close(); });

describe('F4c spec figures through the endpoints (DTSOLAR default ranges, admin@dtsolar.vn)', () => {
  it('GET /dashboard: §4 production series, total, PR line, delta, window', async () => {
    const d = await get('/dashboard');
    expect(d.today).toBe('2025-01-20');
    expect(d.range).toMatchObject({ from: '2025-01-13T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z', previousFrom: '2025-01-06T17:00:00.000Z' });
    expect(d.production.map((p: any) => p.date)).toEqual(['2025-01-14', '2025-01-15', '2025-01-16', '2025-01-17', '2025-01-18', '2025-01-19', '2025-01-20']);
    expect(d.production.map((p: any) => p.energyMwh)).toEqual([52.1, 55.3, 56.7, 58.9, 60.1, 61.5, 61.2]);
    expect(d.production.map((p: any) => p.prPercent)).toEqual([85.4, 86.8, 86.4, 88.0, 89.5, 89.8, 90.5]);
    expect(d.totalEnergyMwh).toBe(405.8);
    expect(d.totalEnergyPrevMwh).toBe(382.1);
    expect(d.totalEnergyDeltaPct).toBe(6.2);
    expect(d.authored).toMatchObject({ production: true, plantStatusLabels: true, aiSuggestion: true, openIncidentsPrevious: true });
  });

  it('GET /dashboard: KPI customers 126 (+5), sites 158 (+3), capacity 86,24 MWp (+2,80)', async () => {
    const d = await get('/dashboard');
    expect(d.kpis).toMatchObject({ customers: 126, plants: 158, capacityMwp: 86.24 });
    expect(d.previous.kpis).toMatchObject({ customers: 121, plants: 155, capacityMwp: 83.44 });
    expect(d.kpis.customers - d.previous.kpis.customers).toBe(5);
    expect(d.kpis.plants - d.previous.kpis.plants).toBe(3);
    expect(Math.round((d.kpis.capacityMwp - d.previous.kpis.capacityMwp) * 100) / 100).toBe(2.8);
  });

  it('GET /dashboard: donut 130 / 20 / 8 with the S2 labels', async () => {
    const d = await get('/dashboard');
    expect(d.plantStatus).toEqual({ hoat_dong: 130, giam_hieu_suat: 20, su_co: 8 });
    expect(d.plantStatusLabels).toEqual({ hoat_dong: '82,3', giam_hieu_suat: '12,7', su_co: '5,0' });
  });

  it('GET /dashboard: S4 suggestion (authored) and S3 previous open incidents 11', async () => {
    const d = await get('/dashboard');
    expect(d.aiSuggestion).toMatchObject({
      authored: true, siteName: 'NM ĐMT Long An 1',
      headline: 'Công trình NM ĐMT Long An 1 đang có dấu hiệu giảm hiệu suất.',
      detail: 'Sản lượng 7 ngày gần nhất thấp hơn 18,7% so với mức trung bình của 4 tuần trước (61,8 MWh/ngày). Hiệu suất (PR) ở mức 78,4%, thấp hơn ngưỡng thông thường (~86–90%).',
      recommendation: 'Kiểm tra, vệ sinh tấm pin và rà soát inverter (đặc biệt INV-02) trong 1–2 ngày tới.',
    });
    expect(d.previous.kpis.openIncidents).toBe(11);
    // Org-wide count: the 7 open fixture alerts (#1-5, #7, #9, F4d) + the open alerts the seed does not own (none on a fresh seed).
    let nonFixtureOpen = 0;
    for (let page = 1; ; page++) {
      const r = await get(`/alerts?page=${page}&pageSize=100`);
      nonFixtureOpen += r.items.filter((x: { fixtureKey: string | null; status: string }) => !x.fixtureKey && x.status === 'mo').length;
      if (r.items.length < 100) break;
    }
    expect(d.kpis.openIncidents).toBe(7 + nonFixtureOpen);
  });

  it('GET /sites/:id/monitoring/summary: S6-S9 authored, domain PR 78,4 % (+1,3 điểm) and inverter temperature 52,6 °C', async () => {
    const s = await get(`/sites/${la1}/monitoring/summary`);
    expect(s).toMatchObject({ date: '2025-01-20', previousDate: '2025-01-19', from: '2025-01-19T17:00:00.000Z', to: '2025-01-20T17:00:00.000Z' });
    expect(s.site).toMatchObject({ name: 'NM ĐMT Long An 1', province: 'Long An', connectorVendor: 'sungrow' });
    expect(s.capacityKwp).toEqual({ value: 86240, authored: true });
    expect(s.power).toMatchObject({ value: 61200, previous: 58400, delta: 2800, deltaPct: 4.8, authored: true });
    expect(s.energy).toMatchObject({ value: 405800, deltaPct: 6.2, deltaLabel: 'so với hôm qua', authored: true });
    expect(s.pr).toEqual({ percent: 78.4, previousPercent: 77.1, deltaPoints: 1.3, authored: false });
    expect(s.inverterTemp.meanC).toBe(52.6);
    expect(s.inverterTemp.authored).toBe(false);
    expect(s.curve).toMatchObject({ authored: true, compareDate: '2025-01-19', totalKwh: 405800, deltaPct: 6.2 });
    expect(s.curve.points.map((p: any) => p.label)).toEqual(['05:00', '06:00', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00']);
    expect(s.curve.points.map((p: any) => p.powerKw / 1000)).toEqual([0, 5.8, 17.3, 32, 44, 51, 58, 61.2, 57.4, 51.6, 35.6, 20, 5.8, 0.4]);
    expect(s.curve.points[7]).toMatchObject({ label: '12:00', powerKw: 61200, prPercent: 78.4 });
    expect(s.weather).toMatchObject({ authored: true, condition: 'Ít mây', temperatureC: 32, humidityPercent: 62, windMs: 3.2, windDirection: 'ĐB', irradianceWm2: 728 });
  });

  it('GET /sites/:id/monitoring/devices: INV-01..03 exact V / A / °C and health (INV-02 minor_warning)', async () => {
    const r = await get(`/sites/${la1}/monitoring/devices`);
    const by = Object.fromEntries(r.items.map((i: any) => [i.code, i]));
    expect([by['INV-01'], by['INV-02'], by['INV-03']].map((i) => [i.voltageV, i.currentA, i.temperatureC, i.health])).toEqual([
      [1103.4, 94.8, 51.9, 'healthy'], [1101.9, 95.6, 74, 'minor_warning'], [1104.7, 93.9, 52.3, 'healthy'],
    ]);
    expect(['INV-04', 'INV-05', 'INV-06', 'INV-07'].map((c) => by[c].temperatureC)).toEqual([47, 48, 47.5, 47.5]);
  });

  it('GET /sites/:id/events: the four S10 events, newest first', async () => {
    const e = await get(`/sites/${la1}/events`);
    const items = e.items ?? e;
    expect(items.map((x: any) => x.at)).toEqual(['2025-01-20T05:36:00.000Z', '2025-01-20T03:15:00.000Z', '2025-01-20T01:57:00.000Z', '2025-01-19T22:32:00.000Z']);
    expect(items.map((x: any) => x.title)).toEqual(['Hệ thống hoạt động ổn định', 'Nhiệt độ inverter cao', 'Kết nối lại thiết bị', 'Bắt đầu phát điện']);
  });

  it('GET /customers summary: active 113 (+6) with the authored previous 107', async () => {
    const c = await get('/customers?pageSize=1');
    expect(c.summary.kpis.active).toMatchObject({ current: 113, previous: 107, delta: 6, authored: true });
    expect(c.summary.kpis.total).toMatchObject({ current: 126, previous: 121, authored: false });
  });

  it('a non-default range computes from domain records, not the authored rows', async () => {
    const d = await get('/dashboard?from=2025-01-13T17:00:00.000Z&to=2025-01-19T17:00:00.000Z');
    expect(d.authored).toEqual({ openIncidentsPrevious: false, production: false, plantStatusLabels: false, aiSuggestion: false });
    expect(d.production.map((p: any) => p.date)).toEqual(['2025-01-14', '2025-01-15', '2025-01-16', '2025-01-17', '2025-01-18', '2025-01-19']);
    expect(d.production.map((p: any) => p.energyMwh)).not.toEqual([52.1, 55.3, 56.7, 58.9, 60.1, 61.5]);
    const sum = d.production.reduce((t: number, p: any) => t + p.energyMwh, 0);
    expect(Math.abs(sum - d.totalEnergyMwh)).toBeLessThan(0.1);
    expect(d.totalEnergyMwh).not.toBe(405.8);
  });
});
