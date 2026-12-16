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
let app: INestApplication;
let token: string;

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1');
  await runSeed(app.get(DataSource));
  token = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
});
afterAll(async () => { await app?.close(); });

describe('ids beyond PostgreSQL bigint (#315)', () => {
  it.each(['9223372036854775808', '99999999999999999999'])('GET /customers/%s → 404, not 500', async (id) => {
    await request(app.getHttpServer()).get(`/api/v1/customers/${id}`).set(bearer(token)).expect(404);
  });

  // Feature routes that used their own id regexes (`/^\d{1,20}$/`, `/^\d+$/`) reached PostgreSQL with an out-of-range bigint → 22003 → 500.
  const BIG = '9223372036854775808';
  const http = () => request(app.getHttpServer());
  it.each([
    ['GET /users/:id', () => http().get(`/api/v1/users/${BIG}`), 404],
    ['GET /files/:id/download', () => http().get(`/api/v1/files/${BIG}/download`), 404],
    ['DELETE /files/:id', () => http().delete(`/api/v1/files/${BIG}`), 404],
    ['GET /files?entityId', () => http().get(`/api/v1/files?entityType=customer&entityId=${BIG}`), 400],
    ['POST /files entityId', () => http().post('/api/v1/files').field('module', 'documents').field('entityType', 'customer').field('entityId', BIG).attach('file', Buffer.from('x'), { filename: 'x.txt', contentType: 'text/plain' }), 400],
    ['GET /support/reports/:id', () => http().get(`/api/v1/support/reports/${BIG}`), 404],
    ['GET /support/reports/:id/status', () => http().get(`/api/v1/support/reports/${BIG}/status`), 404],
    ['GET /support/reports?cursor', () => http().get(`/api/v1/support/reports?cursor=${BIG}`), 400],
    ['POST /integrations/:id/readings', () => http().post(`/api/v1/integrations/${BIG}/readings`).send({ readings: [{ serial: 'SN1', recordedAt: '2026-01-01T00:00:00Z', status: 'online' }] }), 404],
  ] as const)('%s with id 9223372036854775808 → %s, not 500', async (_name, call, status) => {
    await call().set(bearer(token)).expect(status);
  });
});
