import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';

async function makeApp(trustProxy: string): Promise<INestApplication> {
  loadEnv();
  process.env.AUTH_THROTTLE_LIMIT = '3';
  process.env.TRUST_PROXY = trustProxy;
  const app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
  setupApp(app);
  await app.init();
  return app;
}
const bad = (app: INestApplication, xff?: string) => {
  const r = request(app.getHttpServer()).post('/api/v1/auth/login');
  if (xff) r.set('X-Forwarded-For', xff);
  return r.send({ organizationCode: 'DTSOLAR', email: 'admin@dtsolar.vn', password: 'sai' }).then((x) => x.status);
};

describe('auth throttling', () => {
  it('returns 429 after the per-minute limit on login; other routes unaffected', async () => {
    const app = await makeApp('');
    try {
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) codes.push(await bad(app));
      expect(codes).toEqual([401, 401, 401, 429, 429]);
      await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    } finally { await app.close(); }
  });

  it('without TRUST_PROXY, X-Forwarded-For is ignored (one shared bucket)', async () => {
    const app = await makeApp('');
    try {
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) codes.push(await bad(app, `10.0.0.${i}`));
      expect(codes).toEqual([401, 401, 401, 429, 429]);
    } finally { await app.close(); }
  });

  it('with TRUST_PROXY=loopback, different client IPs get independent buckets', async () => {
    const app = await makeApp('loopback');
    try {
      const a: number[] = [];
      for (let i = 0; i < 4; i++) a.push(await bad(app, '203.0.113.1'));
      expect(a).toEqual([401, 401, 401, 429]);
      expect(await bad(app, '203.0.113.2')).toBe(401);
    } finally { await app.close(); }
  });

  it('signup is throttled like login', async () => {
    const app = await makeApp('');
    try {
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) {
        const r = await request(app.getHttpServer()).post('/api/v1/auth/signup').send({ organizationCode: 'x' });
        codes.push(r.status);
      }
      expect(codes).toEqual([400, 400, 400, 429, 429]);
    } finally { await app.close(); }
  });
});
