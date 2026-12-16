import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { loadEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { bearer, loginToken } from './helpers';

loadEnv();
/** An org with a demo clock (`demo_now`): simulated sites default to that fake day, vendor (real-data) sites to the real current day. */
let app: INestApplication;
let ds: DataSource;
let http: ReturnType<typeof request>;
let token = '';
let customerId = '';
let vendorSite = '';
let simSite = '';
let orgId = '';
let prevDemoNow: string | null = null;
const FAKE_DAY = '2025-01-20';
const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

beforeAll(async () => {
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  ds = app.get(DataSource);
  http = request(app.getHttpServer());
  await runSeed(ds);
  token = await loginToken(app, 'DEMO2', 'admin@demo2.vn');
  customerId = (await http.post('/api/v1/customers').set(bearer(token)).send({ name: `VDD ${Date.now().toString(36)}` }).expect(201)).body.id;
  const mk = async (name: string) => (await http.post('/api/v1/sites').set(bearer(token)).send({ customerId, name, capacityKwp: 50, connectorVendor: 'solax', simulationProfile: 'output_drop' }).expect(201)).body.id as string;
  vendorSite = await mk('VDD vendor');
  simSite = await mk('VDD sim');
  orgId = (await ds.query('SELECT organization_id o FROM sites WHERE id = $1', [vendorSite]))[0].o;
  await ds.query("UPDATE sites SET telemetry_source = 'vendor' WHERE id = $1", [vendorSite]);
  prevDemoNow = (await ds.query('SELECT demo_now d FROM organizations WHERE id = $1', [orgId]))[0].d;
  await ds.query('UPDATE organizations SET demo_now = $1 WHERE id = $2', [`${FAKE_DAY} 05:45:00`, orgId]);
}, 60_000);

afterAll(async () => {
  if (orgId) await ds.query('UPDATE organizations SET demo_now = $1 WHERE id = $2', [prevDemoNow, orgId]);
  for (const id of [vendorSite, simSite].filter(Boolean)) await ds.query('DELETE FROM sites WHERE id = $1', [id]);
  if (customerId) await ds.query('DELETE FROM customers WHERE id = $1', [customerId]);
  await app.close();
});

describe('default monitoring day in an org with a demo clock', () => {
  it('a vendor site defaults to the real current day (summary and period view)', async () => {
    const before = vnToday();
    const s = (await http.get(`/api/v1/sites/${vendorSite}/monitoring/summary`).set(bearer(token)).expect(200)).body;
    const after = vnToday();
    const days = [...new Set([before, after])]; // the VN day may roll over mid-request
    expect(days).toContain(s.today);
    expect(days).toContain(s.date);
    expect(s.today).not.toBe(FAKE_DAY);
    const b2 = vnToday();
    const m = (await http.get(`/api/v1/sites/${vendorSite}/monitoring?range=day`).set(bearer(token)).expect(200)).body;
    expect([...new Set([b2, vnToday()])]).toContain(m.date);
  });
  it('a simulated site keeps the demo clock', async () => {
    const s = (await http.get(`/api/v1/sites/${simSite}/monitoring/summary`).set(bearer(token)).expect(200)).body;
    expect(s.today).toBe(FAKE_DAY);
    expect(s.date).toBe(FAKE_DAY);
  });
});
