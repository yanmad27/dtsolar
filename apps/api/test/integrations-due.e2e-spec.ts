import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { loadEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { IntegrationsService } from '../src/modules/integrations/integrations.service';
import { bearer, loginToken } from './helpers';

loadEnv();
let app: INestApplication;
let ds: DataSource;
let customerId = '';
let siteId = '';
let connId = '';
let orgId = '';

beforeAll(async () => {
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  ds = app.get(DataSource);
  await runSeed(ds);
  const token = await loginToken(app, 'DEMO2', 'admin@demo2.vn');
  const http = request(app.getHttpServer());
  customerId = (await http.post('/api/v1/customers').set(bearer(token)).send({ name: `Due ${Date.now().toString(36)}` }).expect(201)).body.id;
  siteId = (await http.post('/api/v1/sites').set(bearer(token)).send({ customerId, name: 'Due site', capacityKwp: 50, connectorVendor: 'solax', simulationProfile: 'output_drop' }).expect(201)).body.id;
  orgId = (await ds.query('SELECT organization_id o FROM sites WHERE id = ?', [siteId]))[0].o;
  await ds.query("UPDATE sites SET telemetry_source = 'vendor' WHERE id = ?", [siteId]);
  const r = await ds.query("INSERT INTO vendor_connections (organization_id, site_id, vendor, mode, external_plant_id, config, enabled, status, last_attempt_at, created_at, updated_at) VALUES (?, ?, 'solax', 'native', 'due-test', '{}', 1, 'connected', NULL, NOW(3), NOW(3))", [orgId, siteId]);
  connId = String(r.insertId);
}, 60_000);

afterAll(async () => {
  if (connId) await ds.query('DELETE FROM vendor_connections WHERE id = ?', [connId]);
  if (siteId) await ds.query('DELETE FROM sites WHERE id = ?', [siteId]);
  if (customerId) await ds.query('DELETE FROM customers WHERE id = ?', [customerId]);
  await app.close();
});

describe('IntegrationsService.due (the worker poll query)', () => {
  const ids = async () => (await app.get(IntegrationsService).due()).map((c) => c.id);
  it('executes (a join + take() with a raw-column orderBy used to throw on every poll) and picks a never-attempted native connection', async () => {
    expect(await ids()).toContain(connId);
  });
  it('skips a connection attempted under 5 minutes ago and picks it up after', async () => {
    await ds.query('UPDATE vendor_connections SET last_attempt_at = ? WHERE id = ?', [new Date(Date.now() - 60_000), connId]);
    expect(await ids()).not.toContain(connId);
    await ds.query('UPDATE vendor_connections SET last_attempt_at = ? WHERE id = ?', [new Date(Date.now() - 6 * 60_000), connId]);
    expect(await ids()).toContain(connId);
  });
  it('skips a locked connection', async () => {
    await ds.query('UPDATE vendor_connections SET locked_until = ? WHERE id = ?', [new Date(Date.now() + 60_000), connId]);
    expect(await ids()).not.toContain(connId);
  });
  describe('exclusions', () => {
    beforeEach(async () => { await ds.query('UPDATE vendor_connections SET last_attempt_at = NULL, locked_until = NULL WHERE id = ?', [connId]); });
    afterEach(async () => {
      await ds.query('UPDATE vendor_connections SET enabled = 1, organization_id = ?, last_attempt_at = NULL, locked_until = NULL WHERE id = ?', [orgId, connId]);
    });
    it('baseline: picked up', async () => { expect(await ids()).toContain(connId); });
    it('skips a connection on a draft site (ban_nhap)', async () => {
      const prev = (await ds.query('SELECT status s FROM sites WHERE id = ?', [siteId]))[0].s;
      try {
        await ds.query("UPDATE sites SET status = 'ban_nhap' WHERE id = ?", [siteId]);
        expect(await ids()).not.toContain(connId);
      } finally { await ds.query('UPDATE sites SET status = ? WHERE id = ?', [prev, siteId]); }
      expect(await ids()).toContain(connId);
    });
    it('skips a disabled connection (enabled = 0)', async () => {
      await ds.query('UPDATE vendor_connections SET enabled = 0 WHERE id = ?', [connId]);
      expect(await ids()).not.toContain(connId);
    });
    it('skips a connection whose organization differs from its site', async () => {
      const other = (await ds.query('SELECT id FROM organizations WHERE id <> ? LIMIT 1', [orgId]))[0].id;
      await ds.query('UPDATE vendor_connections SET organization_id = ? WHERE id = ?', [other, connId]);
      expect(await ids()).not.toContain(connId);
    });
  });
});
