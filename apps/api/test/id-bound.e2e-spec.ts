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
});
