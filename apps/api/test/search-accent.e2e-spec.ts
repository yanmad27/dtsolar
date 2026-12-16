import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { SearchResponse } from '@dt/shared';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { bearer } from './helpers';

// #304 item 8: accent- and case-insensitive search on PostgreSQL (unaccent + lower), literal % and _, NFD input, org-code login case.
loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
let code = '';
let token = '';
let orgId = '';
const PASSWORD = 'matkhau123';
const EMAIL = 'owner@tk.vn';

const names = {
  hanoiC: 'Công ty Hà Nội',
  danangC: 'Công ty Đà Nẵng',
  pctC: 'Khách 50%off',
  pctOtherC: 'Khách 50xoff',
  usC: 'Khách a_b',
  usOtherC: 'Khách axb',
  hanoiS: 'Nhà máy Hà Nội',
  danangS: 'Nhà máy Đà Nẵng',
  pctS: 'Site 70%off',
  pctOtherS: 'Site 70xoff',
  usS: 'Site c_d',
  usOtherS: 'Site cxd',
};
const ids: Record<string, string> = {};

const customerNames = (q: string) => http.get('/api/v1/customers').query({ q }).set(bearer(token)).expect(200).then((r) => (r.body.items as { name: string }[]).map((c) => c.name).sort());
const siteNames = (q: string) => http.get('/api/v1/sites').query({ q }).set(bearer(token)).expect(200).then((r) => (r.body.items as { name: string }[]).map((s) => s.name).sort());
const globalHits = async (q: string) => {
  const body = (await http.get('/api/v1/search').query({ q }).set(bearer(token)).expect(200)).body as SearchResponse;
  return { customers: body.customers.map((h) => h.label).sort(), sites: body.sites.map((h) => h.label).sort() };
};

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1');
  ds = app.get(DataSource);
  http = request(app.getHttpServer());
  code = `SA${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
  const res = await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty TK', organizationCode: code, fullName: 'Chủ', email: EMAIL, password: PASSWORD }).expect(201);
  token = res.body.accessToken as string;
  orgId = String((await ds.query('SELECT id FROM organizations WHERE code = $1', [code]))[0].id);
  for (const k of ['hanoiC', 'danangC', 'pctC', 'pctOtherC', 'usC', 'usOtherC'] as const) {
    ids[k] = (await http.post('/api/v1/customers').set(bearer(token)).send({ name: names[k] }).expect(201)).body.id as string;
  }
  let n = 0;
  for (const k of ['hanoiS', 'danangS', 'pctS', 'pctOtherS', 'usS', 'usOtherS'] as const) {
    n += 1;
    await http.post('/api/v1/sites').set(bearer(token)).send({
      customerId: ids.hanoiC, name: names[k], capacityKwp: 100, connectorVendor: 'growatt',
      devices: [{ type: 'inverter', vendor: 'growatt', serial: `SA${code}${n}`, ratedKw: 50 }],
    }).expect(201);
  }
});

const TENANT_TABLES = ['vendor_readings', 'vendor_connections', 'alert_seen_states', 'ticket_events', 'tickets', 'ticket_sequences', 'alert_analyses', 'alerts', 'customer_activities', 'onboarding_progress', 'impact_survey_items', 'support_reports', 'telemetry_samples', 'site_weather_samples', 'telemetry_daily', 'telemetry_device_daily', 'site_simulations', 'site_stage_history', 'files', 'devices', 'sites', 'customers', 'refresh_tokens', 'refresh_token_families', 'users', 'roles'];
async function dropOrg(orgCode: string): Promise<void> {
  for (const t of TENANT_TABLES) await ds.query(`DELETE FROM ${t} WHERE organization_id = (SELECT id FROM organizations WHERE code = $1)`, [orgCode]).catch(() => undefined);
  await ds.query('DELETE FROM organizations WHERE code = $1', [orgCode]); // not swallowed: an FK left behind must fail loudly
  expect(Number((await ds.query('SELECT count(*) AS n FROM organizations WHERE code = $1', [orgCode]))[0].n)).toBe(0);
}

afterAll(async () => {
  try {
    if (code) await dropOrg(code);
  } finally {
    await app?.close();
  }
});

describe('accent/case-insensitive search (PostgreSQL unaccent + lower)', () => {
  const hanoi = [['ha noi', 'ascii, no accents'], ['HÀ NỘI', 'uppercase with accents'], ['hà nội', 'lowercase with accents'], ['HA NOI', 'uppercase ascii'], ['hÀ nỘi', 'mixed case'], ['Hà Nội', 'exact']] as const;
  const danang = [['da nang', 'ascii (đ folds to d)'], ['ĐÀ NẴNG', 'uppercase Đ'], ['đà nẵng', 'lowercase đ'], ['DA NANG', 'uppercase ascii']] as const;

  it.each(hanoi)('customers: %s finds Hà Nội (%s)', async (q) => { expect(await customerNames(q)).toEqual([names.hanoiC]); });
  it.each(hanoi)('sites: %s finds Hà Nội (%s)', async (q) => { expect(await siteNames(q)).toEqual([names.hanoiS]); });
  it.each(hanoi)('global search: %s finds Hà Nội customer and site (%s)', async (q) => {
    expect(await globalHits(q)).toEqual({ customers: [names.hanoiC], sites: [names.hanoiS] });
  });

  it.each(danang)('customers: %s finds Đà Nẵng (%s)', async (q) => { expect(await customerNames(q)).toEqual([names.danangC]); });
  it.each(danang)('sites: %s finds Đà Nẵng (%s)', async (q) => { expect(await siteNames(q)).toEqual([names.danangS]); });
  it.each(danang)('global search: %s finds Đà Nẵng customer and site (%s)', async (q) => {
    expect(await globalHits(q)).toEqual({ customers: [names.danangC], sites: [names.danangS] });
  });

  it('an NFD-decomposed query finds the NFC-stored name (customers, sites, global)', async () => {
    const nfd = 'Hà Nội'.normalize('NFD');
    expect(nfd).not.toBe('Hà Nội'.normalize('NFC')); // the fixture really is decomposed
    expect(nfd.length).toBeGreaterThan('Hà Nội'.length);
    expect(await customerNames(nfd)).toEqual([names.hanoiC]);
    expect(await siteNames(nfd)).toEqual([names.hanoiS]);
    expect(await globalHits(nfd)).toEqual({ customers: [names.hanoiC], sites: [names.hanoiS] });
    const nfdUpper = 'ĐÀ NẴNG'.normalize('NFD');
    expect(await customerNames(nfdUpper)).toEqual([names.danangC]);
    expect(await siteNames(nfdUpper)).toEqual([names.danangS]);
    expect(await globalHits(nfdUpper)).toEqual({ customers: [names.danangC], sites: [names.danangS] });
  });

  it('% and _ in the query are literal, not wildcards (customers, sites, global)', async () => {
    expect(await customerNames('50%off')).toEqual([names.pctC]);
    expect(await customerNames('a_b')).toEqual([names.usC]);
    expect(await siteNames('70%off')).toEqual([names.pctS]);
    expect(await siteNames('c_d')).toEqual([names.usS]);
    expect(await globalHits('50%off')).toEqual({ customers: [names.pctC], sites: [] });
    expect(await globalHits('c_d')).toEqual({ customers: [], sites: [names.usS] });
    // a bare wildcard matches nothing in this org instead of everything
    expect(await customerNames('%%')).toEqual([]);
    expect(await customerNames('__')).toEqual([]);
  });

  it('does not leak: a query that only matches after folding stays inside the caller org', async () => {
    const other = `SB${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
    const res = await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty Khác', organizationCode: other, fullName: 'Chủ', email: 'o2@tk.vn', password: PASSWORD }).expect(201);
    const t2 = res.body.accessToken as string;
    try {
      for (const q of ['ha noi', 'da nang']) {
        expect((await http.get('/api/v1/customers').query({ q }).set(bearer(t2)).expect(200)).body.items).toEqual([]);
        expect((await http.get('/api/v1/sites').query({ q }).set(bearer(t2)).expect(200)).body.items).toEqual([]);
        const g = (await http.get('/api/v1/search').query({ q }).set(bearer(t2)).expect(200)).body as SearchResponse;
        expect(g).toMatchObject({ customers: [], sites: [], devices: [], tickets: [] });
      }
    } finally {
      await dropOrg(other);
    }
  });
});

describe('organization code login is case-insensitive', () => {
  const login = (organizationCode: string, email = EMAIL) => http.post('/api/v1/auth/login').send({ organizationCode, email, password: PASSWORD });

  it('lowercase, mixed case and padded codes log into the same organization', async () => {
    for (const c of [code, code.toLowerCase(), code.slice(0, 2).toLowerCase() + code.slice(2), `  ${code.toLowerCase()}  `]) {
      const res = await login(c).expect(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(String(res.body.user.organizationId)).toBe(orgId);
    }
  });

  it('the email is case-insensitive too, and a wrong code is rejected', async () => {
    await login(code.toLowerCase(), EMAIL.toUpperCase()).expect(200);
    await login(`${code.toLowerCase()}x`).expect(401);
  });

  it('the seeded demo org logs in as lowercase `dtsolar` (the suite assumes the demo seed, as signup/auth-grace do)', async () => {
    const res = await http.post('/api/v1/auth/login').send({ organizationCode: 'dtsolar', email: 'admin@dtsolar.vn', password: 'demo123' }).expect(200);
    const [row] = await ds.query("SELECT id FROM organizations WHERE code = 'DTSOLAR'");
    expect(String(res.body.user.organizationId)).toBe(String(row.id));
  });
});
