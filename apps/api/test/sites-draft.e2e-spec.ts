import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { SITE_CONNECTION_STATUS_LABELS, SITE_STATUS_LABELS, SITE_SYSTEM_TYPE_LABELS } from '@dt/shared';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { Clock } from '../src/core/clock';
import { AppConfig } from '../src/config/config.module';
import { SiteProjectsAddModel1796950000000 } from '../src/database/migrations/1796950000000-SiteProjectsAddModel';
import { runSeed } from '../src/database/seeds/seed';
import { generateSite } from '../src/modules/telemetry/telemetry.generator';
import { TelemetryProcessor } from '../src/modules/telemetry/telemetry.processor';
import { bearer, loginToken } from './helpers';

loadEnv();
let app: INestApplication;
let http: ReturnType<typeof request>;
let owner: string;
let other: string;
let viewer: string;
let cust: string;
let foreignCust: string;
const created: string[] = [];
const uniq = () => `D${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();

async function signup(): Promise<string> {
  const code = uniq(); created.push(code);
  const res = await http.post('/api/v1/auth/signup').send({ organizationName: 'Công ty NH', organizationCode: code, fullName: 'Chủ', email: 'o@nh.vn', password: 'matkhau123' }).expect(201);
  return res.body.accessToken as string;
}
const mkCustomer = async (t: string) => (await http.post('/api/v1/customers').set(bearer(t)).send({ name: 'KH nháp' }).expect(201)).body.id as string;
const post = (t: string, b: Record<string, unknown>) => http.post('/api/v1/sites').set(bearer(t)).send(b);
const full = (extra: Record<string, unknown> = {}) => ({
  customerId: cust, name: 'NM ĐMT Long An 2', capacityKwp: 1000, address: 'Xã Tân Lập, Huyện Thủ Thừa, Tỉnh Long An', systemType: 'ap_mai', inverterCount: 10,
  connectorVendor: 'huawei_fusionsolar', connectionStatus: 'da_ket_noi', notes: 'Công trình giai đoạn 1.', ...extra,
});

beforeAll(async () => {
  process.env.AUTH_THROTTLE_LIMIT = '1000';
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  await runSeed(app.get(DataSource));
  http = request(app.getHttpServer());
  owner = await signup();
  other = await signup();
  cust = await mkCustomer(owner);
  foreignCust = await mkCustomer(other);
  viewer = await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn');
});
afterAll(async () => {
  const ds = app.get(DataSource);
  for (const code of created) {
    const org = '(SELECT id FROM organizations WHERE code = ?)';
    for (const t of ['site_simulations', 'devices', 'sites', 'customers']) await ds.query(`DELETE FROM ${t} WHERE organization_id = ${org}`, [code]).catch(() => undefined);
    await ds.query('DELETE FROM organizations WHERE code = ?', [code]).catch(() => undefined);
  }
  await app.close();
});

describe('enum labels', () => {
  it('has Vietnamese labels for the new enums', () => {
    expect(SITE_SYSTEM_TYPE_LABELS.ap_mai).toBe('Điện mặt trời áp mái');
    expect(SITE_CONNECTION_STATUS_LABELS.da_ket_noi).toBe('Đã kết nối');
    expect(SITE_STATUS_LABELS.ban_nhap).toBe('Bản nháp');
  });
});

describe('full site (design 01)', () => {
  it('stores system type, inverter count, connection status and notes', async () => {
    const res = await post(owner, full()).expect(201);
    expect(res.body).toMatchObject({ systemType: 'ap_mai', inverterCount: 10, connectionStatus: 'da_ket_noi', notes: 'Công trình giai đoạn 1.', isDraft: false, status: 'dang_hoat_dong' });
  });
  it('keeps the legacy minimal create working (new fields default)', async () => {
    const res = await post(owner, { customerId: cust, name: 'Tối giản', capacityKwp: 5 }).expect(201);
    expect(res.body).toMatchObject({ systemType: null, inverterCount: null, connectionStatus: 'chua_ket_noi', notes: null, isDraft: false });
  });
  it('rejects notes over 500 chars, bad enums and a negative inverter count', async () => {
    await post(owner, full({ notes: 'x'.repeat(501) })).expect(400);
    await post(owner, full({ systemType: 'bad' })).expect(400);
    await post(owner, full({ connectionStatus: 'bad' })).expect(400);
    await post(owner, full({ inverterCount: -1 })).expect(400);
    await post(owner, full({ notes: 'x'.repeat(500), name: 'Ghi chú 500' })).expect(201);
  });
  it('still requires capacityKwp when not a draft', async () => {
    await post(owner, full({ capacityKwp: undefined })).expect(400);
  });
});

describe('draft and publish', () => {
  it('creates a draft with missing fields, excluded from the summary and the customer stats', async () => {
    const before = (await http.get('/api/v1/sites').set(bearer(owner)).expect(200)).body.summary;
    const res = await post(owner, { customerId: cust, name: 'Nháp 1', status: 'ban_nhap' }).expect(201);
    expect(res.body).toMatchObject({ status: 'ban_nhap', isDraft: true, capacityKwp: 0, systemType: null, connectorVendor: null });
    const list = (await http.get('/api/v1/sites?status=ban_nhap').set(bearer(owner)).expect(200)).body;
    expect(list.items.map((s: { id: string }) => s.id)).toContain(res.body.id);
    expect(list.summary).toEqual(before);
    const ds = app.get(DataSource);
    expect((await ds.query('SELECT COUNT(*) n FROM site_simulations WHERE site_id = ?', [res.body.id]))[0].n).toBe('0'); // scenario starts on publish
  });
  it('a draft still needs customerId + name and validates the fields it does have', async () => {
    await post(owner, { name: 'x', status: 'ban_nhap' }).expect(400);
    await post(owner, { customerId: cust, status: 'ban_nhap' }).expect(400);
    await post(owner, { customerId: cust, name: 'x', status: 'ban_nhap', capacityKwp: 'abc' }).expect(400);
    await post(owner, { customerId: foreignCust, name: 'x', status: 'ban_nhap' }).expect(404);
  });
  it('publish fails while required fields are missing, then succeeds once filled', async () => {
    const d = (await post(owner, { customerId: cust, name: 'Nháp 2', status: 'ban_nhap', capacityKwp: 800 }).expect(201)).body;
    const fail = await http.post(`/api/v1/sites/${d.id}/publish`).set(bearer(owner)).expect(400);
    expect(fail.body).toMatchObject({ statusCode: 400, error: 'Bad Request' });
    for (const label of ['Địa chỉ', 'Loại hệ thống', 'Số lượng inverter', 'Hãng inverter', 'Ngày vận hành']) expect(fail.body.message).toContain(label);
    expect(fail.body.message).not.toContain('Công suất');
    await http.patch(`/api/v1/sites/${d.id}`).set(bearer(owner)).send({ address: 'Long An', systemType: 'mat_dat', inverterCount: 4, connectorVendor: 'sungrow' }).expect(200);
    const noDate = await http.post(`/api/v1/sites/${d.id}/publish`).set(bearer(owner)).expect(400);
    expect(noDate.body.message).toBe('Thiếu thông tin bắt buộc: Ngày vận hành'); // only the date is missing
    await http.patch(`/api/v1/sites/${d.id}`).set(bearer(owner)).send({ commissioningDate: '2025-01-20' }).expect(200);
    const ok = await http.post(`/api/v1/sites/${d.id}/publish`).set(bearer(owner)).expect(200);
    expect(ok.body).toMatchObject({ status: 'dang_hoat_dong', isDraft: false, systemType: 'mat_dat', connectorVendor: 'sungrow' });
    const ds = app.get(DataSource);
    expect((await ds.query('SELECT COUNT(*) n FROM site_simulations WHERE site_id = ?', [d.id]))[0].n).toBe('1');
    await http.post(`/api/v1/sites/${d.id}/publish`).set(bearer(owner)).expect(409); // already published
  });
  it('PATCH cannot publish a draft or turn a published site into a draft', async () => {
    const d = (await post(owner, { customerId: cust, name: 'Nháp 3', status: 'ban_nhap' }).expect(201)).body;
    await http.patch(`/api/v1/sites/${d.id}`).set(bearer(owner)).send({ status: 'dang_hoat_dong' }).expect(400);
    const p = (await post(owner, full({ name: 'Đã xuất bản' })).expect(201)).body;
    await http.patch(`/api/v1/sites/${p.id}`).set(bearer(owner)).send({ status: 'ban_nhap' }).expect(400);
    await http.patch(`/api/v1/sites/${d.id}`).set(bearer(owner)).send({ notes: 'ghi chú mới' }).expect(200);
  });
  it('publish requires sites:write', async () => {
    const d = (await post(owner, { customerId: cust, name: 'Nháp 4', status: 'ban_nhap' }).expect(201)).body;
    await http.post(`/api/v1/sites/${d.id}/publish`).set(bearer(viewer)).expect(403);
  });
  it('isolates orgs: another tenant gets 404 on read, patch and publish of a draft', async () => {
    const d = (await post(owner, { customerId: cust, name: 'Nháp 5', status: 'ban_nhap' }).expect(201)).body;
    await http.get(`/api/v1/sites/${d.id}`).set(bearer(other)).expect(404);
    await http.patch(`/api/v1/sites/${d.id}`).set(bearer(other)).send({ notes: 'x' }).expect(404);
    await http.post(`/api/v1/sites/${d.id}/publish`).set(bearer(other)).expect(404);
    const otherList = (await http.get('/api/v1/sites?status=ban_nhap').set(bearer(other)).expect(200)).body;
    expect(otherList.items).toHaveLength(0);
  });
});

describe('GET /connectors', () => {
  it('returns adapter options with info text for several vendors', async () => {
    const res = await http.get('/api/v1/connectors').set(bearer(viewer)).expect(200);
    const huawei = res.body.find((c: { vendor: string }) => c.vendor === 'huawei_fusionsolar');
    expect(huawei).toMatchObject({ optionLabel: 'Huawei (FusionSolar)', infoText: 'Kết nối trực tiếp với nền tảng FusionSolar của Huawei để tự động thu thập dữ liệu sản lượng, hiệu suất và trạng thái thiết bị.' });
    const vendors = res.body.map((c: { vendor: string }) => c.vendor);
    expect(vendors).toEqual(expect.arrayContaining(['huawei_fusionsolar', 'sungrow', 'growatt', 'deye']));
    for (const c of res.body) { expect(c.optionLabel).toBeTruthy(); expect(c.infoText).toBeTruthy(); }
    await http.get('/api/v1/connectors').expect(401);
  });
});

describe('drafts never enter operations', () => {
  it('no telemetry, simulate, monitoring, detection or dashboard energy for a draft; normal after publish', async () => {
    const ds = app.get(DataSource);
    const org = String((await ds.query('SELECT id FROM organizations WHERE code = ?', [created[0]]))[0].id);
    const d = (await post(owner, {
      customerId: cust, name: 'Nháp vận hành', status: 'ban_nhap', capacityKwp: 500, inverterCount: 2, address: 'Long An', systemType: 'ap_mai', connectorVendor: 'huawei_fusionsolar', commissioningDate: '2025-01-20',
      devices: [{ type: 'inverter', vendor: 'huawei_fusionsolar', serial: `DR-${uniq()}-1` }, { type: 'inverter', vendor: 'huawei_fusionsolar', serial: `DR-${uniq()}-2` }],
    }).expect(201)).body;
    const samples = async () => Number((await ds.query('SELECT COUNT(*) n FROM telemetry_samples WHERE site_id = ?', [d.id]))[0].n);
    const processor = new TelemetryProcessor(app.get(AppConfig), ds, app.get(Clock));

    await processor.refreshAll(undefined, [org]); // scheduled refresh skips drafts (the org's other published sites are processed)
    expect(await generateSite(ds, org, d.id)).toBeNull(); // generator takes no draft under the lock
    expect(await samples()).toBe(0);
    expect((await ds.query('SELECT COUNT(*) n FROM site_simulations WHERE site_id = ?', [d.id]))[0].n).toBe('0');
    await http.post(`/api/v1/sites/${d.id}/telemetry/simulate`).set(bearer(owner)).send({}).expect(409);
    await http.get(`/api/v1/sites/${d.id}/monitoring?range=day`).set(bearer(owner)).expect(404);
    await http.post(`/api/v1/sites/${d.id}/detect`).set(bearer(owner)).expect(409);
    const dash = (await http.get('/api/v1/dashboard').set(bearer(owner)).expect(200)).body;
    expect(dash.production).toEqual([]);
    expect(dash.totalEnergyMwh).toBe(0);
    expect(dash.kpis.plants).toBe((await http.get('/api/v1/sites').set(bearer(owner)).expect(200)).body.summary.total);

    await http.post(`/api/v1/sites/${d.id}/publish`).set(bearer(owner)).expect(200);
    await processor.refreshAll(undefined, [org]);
    expect(await samples()).toBeGreaterThan(0);
    await http.get(`/api/v1/sites/${d.id}/monitoring?range=day`).set(bearer(owner)).expect(200);
    await http.post(`/api/v1/sites/${d.id}/detect`).set(bearer(owner)).expect(200);
  });
});

describe('summary deviceCount', () => {
  it('counts devices of live, non-draft sites only', async () => {
    const base = (await http.get('/api/v1/sites').set(bearer(other)).expect(200)).body.summary.deviceCount;
    const c = (await post(other, { customerId: foreignCust, name: 'Nháp thiết bị', status: 'ban_nhap', devices: [{ type: 'inverter', vendor: 'deye', serial: `DC-${uniq()}` }] }).expect(201)).body;
    expect((await http.get('/api/v1/sites').set(bearer(other)).expect(200)).body.summary.deviceCount).toBe(base);
    await post(other, { customerId: foreignCust, name: 'Có thiết bị', capacityKwp: 10, devices: [{ type: 'inverter', vendor: 'deye', serial: `DC-${uniq()}` }] }).expect(201);
    expect((await http.get('/api/v1/sites').set(bearer(other)).expect(200)).body.summary.deviceCount).toBe(base + 1);
    await http.delete(`/api/v1/sites/${c.id}`).set(bearer(other)).expect(204);
  });
});

describe('migration SiteProjectsAddModel down', () => {
  it('refuses while a live draft exists, and reverts/re-applies without one', async () => {
    const ds = app.get(DataSource);
    const qr = ds.createQueryRunner();
    const mig = new SiteProjectsAddModel1796950000000();
    const d = (await post(owner, { customerId: cust, name: 'Nháp migration', status: 'ban_nhap' }).expect(201)).body;
    const live = Number((await ds.query("SELECT COUNT(*) n FROM sites WHERE status = 'ban_nhap' AND deleted_at IS NULL"))[0].n);
    await expect(mig.down(qr)).rejects.toThrow(`Cannot revert SiteProjectsAddModel: ${live} draft site(s)`);
    expect(await ds.query("SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sites' AND COLUMN_NAME = 'notes'")).toHaveLength(1);
    expect((await ds.query('SELECT status FROM sites WHERE id = ?', [d.id]))[0].status).toBe('ban_nhap'); // not promoted
    await ds.query("UPDATE sites SET deleted_at = NOW(6) WHERE status = 'ban_nhap' AND deleted_at IS NULL");
    await mig.down(qr);
    try {
      expect(await ds.query("SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sites' AND COLUMN_NAME IN ('notes','system_type','inverter_count','connection_status')")).toHaveLength(0);
    } finally {
      await mig.up(qr);
      await qr.release();
    }
    expect(await ds.query("SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'sites' AND COLUMN_NAME = 'notes'")).toHaveLength(1);
  });
});
