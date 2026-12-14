import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { bearer } from './helpers';

loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let ds: DataSource;
const orgCodes: string[] = [];
const uniq = () => `L${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();

async function signup(): Promise<{ token: string; org: string }> {
  const code = uniq(); orgCodes.push(code);
  const res = await http.post('/api/v1/auth/signup').send({
    organizationName: 'Công ty LS', organizationCode: code, fullName: 'Chủ', email: 'o@ls.vn', password: 'matkhau123',
  }).expect(201);
  const [{ id }] = await ds.query('SELECT id FROM organizations WHERE code = ?', [code]);
  return { token: res.body.accessToken as string, org: String(id) };
}

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  ds = app.get(DataSource);
  http = request(app.getHttpServer());
});
afterAll(async () => {
  for (const code of orgCodes) {
    const w = '(SELECT id FROM organizations WHERE code = ?)';
    await ds.query(`DELETE FROM demo_screen_summaries WHERE organization_id = ${w}`, [code]).catch(() => undefined);
    await ds.query(`DELETE FROM sites WHERE organization_id = ${w}`, [code]).catch(() => undefined);
    await ds.query(`DELETE FROM customers WHERE organization_id = ${w}`, [code]).catch(() => undefined);
    await ds.query('DELETE FROM organizations WHERE code = ?', [code]).catch(() => undefined);
  }
  await app.close();
});

interface Item { id: string; name: string; siteCount: number; capacityMwp: number | null }
const mk = (t: string, b: Record<string, unknown>) => http.post('/api/v1/customers').set(bearer(t)).send(b).expect(201).then((r) => r.body.id as string);
const addSite = (t: string, customerId: string, name: string, capacityKwp: number, status?: string) =>
  http.post('/api/v1/sites').set(bearer(t)).send({ customerId, name, capacityKwp, connectorVendor: 'huawei_fusionsolar', ...(status ? { status } : {}) }).then((r) => { if (r.status !== 201) throw new Error(JSON.stringify(r.body)); return r; });
const list = (t: string, qs = '') => http.get(`/api/v1/customers${qs}`).set(bearer(t));
const names = (r: { body: { items: Item[] } }) => r.body.items.map((c) => c.name);

describe('customers list: sort, paging, filters', () => {
  let t: string;
  beforeAll(async () => {
    ({ token: t } = await signup());
    // name, sites (capacity kWp each), created_at VN-agnostic UTC
    const spec: [string, number[], string][] = [
      ['Delta', [1000, 2000], '2025-01-01 00:00:00'], ['Alpha', [500], '2025-01-02 00:00:00'], ['Charlie', [], '2025-01-03 00:00:00'],
      ['Bravo', [1000, 2000], '2025-01-03 00:00:00'], // ties Delta on siteCount/capacity and Charlie on created_at
    ];
    for (const [name, caps, created] of spec) {
      const id = await mk(t, { name, code: name.toUpperCase() });
      for (const [i, c] of caps.entries()) await addSite(t, id, `${name}-s${i}`, c);
      await ds.query('UPDATE customers SET created_at = ? WHERE id = ?', [created, id]);
    }
  });

  it('default sort is created_at desc, id desc (stable ties)', async () => {
    expect(names(await list(t).expect(200))).toEqual(['Bravo', 'Charlie', 'Alpha', 'Delta']); // Bravo (newer id) before Charlie
  });

  it.each([
    ['name:asc', ['Alpha', 'Bravo', 'Charlie', 'Delta']],
    ['name:desc', ['Delta', 'Charlie', 'Bravo', 'Alpha']],
    ['siteCount:asc', ['Charlie', 'Alpha', 'Bravo', 'Delta']], // Bravo/Delta tie → id desc
    ['siteCount:desc', ['Bravo', 'Delta', 'Alpha', 'Charlie']],
    ['capacity:asc', ['Charlie', 'Alpha', 'Bravo', 'Delta']],
    ['capacity:desc', ['Bravo', 'Delta', 'Alpha', 'Charlie']],
    ['createdAt:asc', ['Delta', 'Alpha', 'Bravo', 'Charlie']],
    ['createdAt:desc', ['Bravo', 'Charlie', 'Alpha', 'Delta']],
  ])('sort=%s', async (sort, expected) => {
    expect(names(await list(t, `?sort=${sort}`).expect(200))).toEqual(expected);
  });

  it('paging is consistent across pages with a sort that has ties', async () => {
    const a = await list(t, '?sort=siteCount:desc&pageSize=10&page=1').expect(200);
    expect(a.body).toMatchObject({ total: 4, page: 1, pageSize: 10 });
    expect(a.body.items[0]).toMatchObject({ siteCount: 2, capacityMwp: 3 });
  });

  it('rejects unknown sort key / direction (400) and pageSize above 100', async () => {
    await list(t, '?sort=phone:asc').expect(400);
    await list(t, '?sort=name:up').expect(400);
    await list(t, '?sort=c.name').expect(400);
    await list(t, '?pageSize=101').expect(400);
  });

  it('pageSize 10/20/50 with total', async () => {
    for (let i = 0; i < 26; i++) await mk(t, { name: `Khach ${String(i).padStart(2, '0')}`, code: `K${i}` });
    for (const [size, n] of [[10, 10], [20, 20], [50, 30]] as const) {
      const r = await list(t, `?pageSize=${size}`).expect(200);
      expect(r.body).toMatchObject({ total: 30, pageSize: size });
      expect(r.body.items).toHaveLength(n);
    }
    const p3 = await list(t, '?pageSize=10&page=3').expect(200);
    expect(p3.body.items).toHaveLength(10);
    const all = (await Promise.all([1, 2, 3].map((p) => list(t, `?pageSize=10&page=${p}`)))).flatMap((r) => r.body.items.map((c: Item) => c.id));
    expect(new Set(all).size).toBe(30); // no duplicates / gaps
  });

  it('filters: status, type, q (name, code, contact)', async () => {
    await mk(t, { name: 'Zeta Farm', code: 'ZF-1', type: 'ho_san_xuat', status: 'inactive', contactName: 'Nguyễn Văn Minh' });
    expect(names(await list(t, '?type=ho_san_xuat').expect(200))).toEqual(['Zeta Farm']);
    expect(names(await list(t, '?status=inactive').expect(200))).toEqual(['Zeta Farm']);
    expect((await list(t, '?q=zf-1').expect(200)).body.total).toBe(1);
    expect((await list(t, '?q=Minh').expect(200)).body.total).toBe(1);
    expect((await list(t, '?q=Zeta&status=active').expect(200)).body.total).toBe(0);
    await mk(t, { name: 'Khach Ma', code: 'KH-0009' });
    await mk(t, { name: 'Khach Ma Dai', code: 'KH-00090' });
    expect(names(await list(t, '?q=KH-0009').expect(200))).toEqual(['Khach Ma']); // an exact code returns that customer only
    expect((await list(t, '?q=KH-000').expect(200)).body.total).toBe(2); // a partial code still matches by contains
    await list(t, '?status=bad').expect(400);
  });

  it('sort/filters are tenant-scoped', async () => {
    const o = await signup();
    await mk(o.token, { name: 'Only Other' });
    expect(names(await list(o.token, '?sort=name:asc').expect(200))).toEqual(['Only Other']);
    expect((await list(t, '?q=Only Other').expect(200)).body.total).toBe(0);
  });
});

describe('customers summary KPIs', () => {
  it('current / previous / delta at a controlled demo_now; org isolation', async () => {
    const a = await signup();
    // now = 2025-01-20 12:45 VN = 05:45Z; window = 14–20/01 VN → since = 2025-01-13 17:00Z
    await ds.query('UPDATE organizations SET demo_now = ? WHERE id = ?', ['2025-01-20 05:45:00', a.org]);
    const mkAt = async (name: string, type: string, status: string, createdAt: string) => {
      const id = await mk(a.token, { name, type, status });
      await ds.query('UPDATE customers SET created_at = ? WHERE id = ?', [createdAt, id]);
      return id;
    };
    await mkAt('Old DN active', 'doanh_nghiep', 'active', '2024-12-01 00:00:00');
    await mkAt('Old DN inactive', 'doanh_nghiep', 'inactive', '2024-12-02 00:00:00');
    await mkAt('Old Ho active', 'ho_san_xuat', 'active', '2024-12-03 00:00:00');
    await mkAt('Edge before window', 'doanh_nghiep', 'active', '2025-01-13 16:59:59'); // 13/01 23:59:59 VN: previous
    await mkAt('Edge in window', 'doanh_nghiep', 'active', '2025-01-13 17:00:00'); // 14/01 00:00 VN: new
    await mkAt('New Ho inactive', 'ho_san_xuat', 'inactive', '2025-01-19 03:00:00');
    const gone = await mkAt('Deleted in window', 'doanh_nghiep', 'active', '2024-12-04 00:00:00');
    await http.delete(`/api/v1/customers/${gone}`).set(bearer(a.token)).expect(204);
    await ds.query('UPDATE customers SET deleted_at = ? WHERE id = ?', ['2025-01-16 00:00:00', gone]); // deleted inside the window

    const s = (await list(a.token).expect(200)).body.summary;
    expect(s.kpis.total).toEqual({ current: 6, previous: 5, delta: 1 + 0 + 0, deltaPct: 20, authored: false }); // prev: 3 old + edge-before + deleted-then-alive
    expect(s.kpis.enterprise).toEqual({ current: 4, previous: 4, delta: 0, deltaPct: 0, authored: false });
    expect(s.kpis.active).toEqual({ current: 4, previous: 4, delta: 0, deltaPct: 0, authored: false });
    expect(s.newLast7Days).toEqual({ total: 2, enterprise: 1, active: 1 });
    expect(s).toMatchObject({ total: 6, enterprise: 4, active: 4 });

    // R2: an authored S5 row is used only for the org's default window, flagged authored; other KPIs stay domain
    const put = (org: string) => ds.query("INSERT INTO demo_screen_summaries (organization_id, screen, metric_key, scope_key, range_key, value) VALUES (?, 'customers', 'kpi.active.previous', 'org', 'W7', ?)", [org, JSON.stringify({ previous: 2 })]);
    await put(a.org);
    const authored = (await list(a.token).expect(200)).body.summary.kpis;
    expect(authored.active).toEqual({ current: 4, previous: 2, delta: 2, deltaPct: 100, authored: true });
    expect(authored.total.authored).toBe(false);
    const other = (await list(a.token, '?from=2025-01-13&to=2025-01-20').expect(200)).body.summary.kpis.active; // non-default window
    expect(other.authored).toBe(false);
    expect(other.previous).not.toBe(2);
    await list(a.token, '?from=2025-01-13').expect(400);
    const b = await signup();
    await put(b.org); // org B has the row but no demo_now: ignored
    expect((await list(b.token).expect(200)).body.summary.kpis.active).toMatchObject({ authored: false, previous: 0 });
    const c = await signup(); // org A's row is never used for another org
    await ds.query('UPDATE organizations SET demo_now = ? WHERE id = ?', ['2025-01-20 05:45:00', c.org]);
    expect((await list(c.token).expect(200)).body.summary.kpis.active.authored).toBe(false);
    expect((await list(b.token).expect(200)).body.summary.kpis.total).toEqual({ current: 0, previous: 0, delta: 0, deltaPct: null, authored: false });
  });
});

describe('customers summary window', () => {
  it('web instant window matches W7; current is taken at min(window end, now); nothing after org now is counted', async () => {
    const a = await signup();
    await ds.query('UPDATE organizations SET demo_now = ? WHERE id = ?', ['2025-01-20 05:45:00', a.org]); // 12:45 VN
    const mkAt = async (name: string, createdAt: string) => {
      const id = await mk(a.token, { name });
      await ds.query('UPDATE customers SET created_at = ? WHERE id = ?', [createdAt, id]);
    };
    await mkAt('Old', '2024-12-01 00:00:00');
    await mkAt('Jan 10', '2025-01-10 03:00:00');
    await mkAt('Jan 19', '2025-01-19 03:00:00');
    await mkAt('Later today (after demo_now)', '2025-01-20 08:00:00'); // 15:00 VN, same VN day, after org now
    await ds.query("INSERT INTO demo_screen_summaries (organization_id, screen, metric_key, scope_key, range_key, value) VALUES (?, 'customers', 'kpi.active.previous', 'org', 'W7', ?)", [a.org, JSON.stringify({ previous: 1 })]);

    // the exact pair the web sends for "7 ngày qua"
    const w7 = (await list(a.token, '?from=2025-01-13T17:00:00.000Z&to=2025-01-20T17:00:00.000Z').expect(200)).body.summary;
    expect(w7.kpis.active).toMatchObject({ current: 3, previous: 1, authored: true });
    expect(w7).toMatchObject({ total: 3, newLast7Days: { total: 1 } }); // legacy counts capped at org now too
    expect(w7.kpis.total).toMatchObject({ current: 3, previous: 2, authored: false });
    expect((await list(a.token).expect(200)).body.summary.kpis.active.authored).toBe(true); // default window = same

    // past window 07/01–13/01 (VN): as_of = window end → neither Jan 19 nor later counts
    const past = (await list(a.token, '?from=2025-01-06T17:00:00.000Z&to=2025-01-13T17:00:00.000Z').expect(200)).body.summary;
    expect(past.kpis.total).toMatchObject({ current: 2, previous: 1, authored: false });
    expect(past.newLast7Days.total).toBe(1);
    expect(past.total).toBe(2);
    await list(a.token, '?from=2025-01-13T17:00:00.000Z&to=2025-01-13T17:00:00.000Z').expect(400);

    // a customer created exactly at the window's exclusive end is not counted in a historical window
    await mkAt('Exactly at to', '2025-01-13 17:00:00');
    const edge = (await list(a.token, '?from=2025-01-06T17:00:00.000Z&to=2025-01-13T17:00:00.000Z').expect(200)).body.summary;
    expect(edge.kpis.total.current).toBe(2);
    expect(edge.total).toBe(2);

    // DATETIME(6): 16:59:59.999500 is before the exclusive end 17:00:00 and must be counted
    const fid = await mk(a.token, { name: 'Fractional ms' });
    await ds.query('UPDATE customers SET created_at = ? WHERE id = ?', ['2025-01-13 16:59:59.999500', fid]);
    const frac = (await list(a.token, '?from=2025-01-06T17:00:00.000Z&to=2025-01-13T17:00:00.000Z').expect(200)).body.summary;
    expect(frac.kpis.total.current).toBe(3);
    expect(frac.newLast7Days.total).toBe(2); // Jan 10 + the fractional row

    // future window (Jan 22–28, org now 20/01): current = previous = count at now, delta 0, never negative
    await mkAt('Jan 21', '2025-01-21 03:00:00'); // after org now: never counted anywhere
    const fut = (await list(a.token, '?from=2025-01-21T17:00:00.000Z&to=2025-01-28T17:00:00.000Z').expect(200)).body.summary;
    expect(fut.kpis.total).toMatchObject({ current: 5, previous: 5, delta: 0 });
    expect(fut.kpis.active.authored).toBe(false);
  });
});

describe('GET /customers/:id', () => {
  it('returns contact fields and a sites summary without drafts; cross-tenant 404', async () => {
    const a = await signup(); const b = await signup();
    const id = await mk(a.token, {
      name: 'Công ty CP ABC Solar', contactName: 'Nguyễn Văn Minh', contactSalutation: 'Anh', contactTitle: 'Giám đốc kỹ thuật',
      phone: '0903 123 456', email: 'minh@abc.vn', province: 'TP. Hồ Chí Minh',
    });
    await addSite(a.token, id, 'Site B', 2500);
    await addSite(a.token, id, 'Site A', 1000);
    await http.post('/api/v1/sites').set(bearer(a.token)).send({ customerId: id, name: 'Nháp', status: 'ban_nhap' }).expect(201);
    const r = await http.get(`/api/v1/customers/${id}`).set(bearer(a.token)).expect(200);
    expect(r.body).toMatchObject({
      id, contactName: 'Nguyễn Văn Minh', contactSalutation: 'Anh', contactTitle: 'Giám đốc kỹ thuật', phone: '0903 123 456',
      email: 'minh@abc.vn', province: 'TP. Hồ Chí Minh', type: 'doanh_nghiep', status: 'active', siteCount: 2, capacityMwp: 3.5,
    });
    expect(r.body.sites).toMatchObject({ total: 2, capacityMwp: 3.5 });
    expect(r.body.sites.items.map((s: { name: string }) => s.name)).toEqual(['Site A', 'Site B']);
    expect(r.body.sites.items[0]).toMatchObject({ capacityKwp: 1000, connectorVendor: 'huawei_fusionsolar', status: 'dang_hoat_dong', lifecycleStage: 'van_hanh' });
    expect(r.body.sites.items[0].id).toMatch(/^\d+$/);
    await http.get(`/api/v1/customers/${id}`).set(bearer(b.token)).expect(404);
    await http.get('/api/v1/customers/abc').set(bearer(a.token)).expect(404);
  });
});

describe('customers list: sort by type and province', () => {
  it.each([
    ['type:asc'],
    ['province:asc'],
    ['province:desc'],
  ])('sort=%s', async (sort) => {
    const { token } = await signup();
    await mk(token, { name: 'Dn1', code: 'D1', type: 'doanh_nghiep', province: 'Cần Thơ' });
    await mk(token, { name: 'Dn2', code: 'D2', type: 'doanh_nghiep', province: 'Bình Dương' });
    await mk(token, { name: 'Hsx', code: 'H1', type: 'ho_san_xuat', province: 'An Giang' });
    await mk(token, { name: 'Hgd', code: 'G1', type: 'ho_gia_dinh', province: 'Đồng Nai' });
    const got = names(await list(token, `?sort=${sort}`).expect(200));
    const expected = { 'type:asc': ['Dn2', 'Dn1', 'Hgd', 'Hsx'], 'province:asc': ['Hsx', 'Dn2', 'Dn1', 'Hgd'], 'province:desc': ['Hgd', 'Dn1', 'Dn2', 'Hsx'] }[sort as string];
    expect(got).toEqual(expected);
  });
});
