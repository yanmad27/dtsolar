import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv, readEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';

loadEnv();

const cookieOf = (res: request.Response): string => {
  const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('dt_refresh='));
  if (!raw) throw new Error('no dt_refresh cookie');
  return raw.split(';')[0];
};

async function boot(grace: string) {
  process.env.AUTH_REFRESH_GRACE_SECONDS = grace;
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app: INestApplication = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await runSeed(app.get(DataSource));
  const http = request(app.getHttpServer());
  const login = async () =>
    cookieOf(await http.post('/api/v1/auth/login').send({ organizationCode: 'DTSOLAR', email: 'admin@dtsolar.vn', password: 'demo123' }).expect(200));
  const refresh = (c: string) => http.post('/api/v1/auth/refresh').set('Cookie', c);
  return { app, http, login, refresh };
}

describe('AUTH_REFRESH_GRACE_SECONDS env', () => {
  it('defaults to 15, accepts 0-60, rejects the rest', () => {
    const base = { ...process.env } as Record<string, string | undefined>;
    delete base.AUTH_REFRESH_GRACE_SECONDS;
    expect(readEnv(base as never).refreshGraceSeconds).toBe(15);
    for (const [v, n] of [['0', 0], ['60', 60], ['7', 7]] as const) {
      expect(readEnv({ ...base, AUTH_REFRESH_GRACE_SECONDS: v } as never).refreshGraceSeconds).toBe(n);
    }
    for (const v of ['61', '-1', '1.5', 'abc']) {
      expect(() => readEnv({ ...base, AUTH_REFRESH_GRACE_SECONDS: v } as never)).toThrow(/AUTH_REFRESH_GRACE_SECONDS/);
    }
  });
});

describe('refresh grace window (1 s)', () => {
  let t: Awaited<ReturnType<typeof boot>>;
  beforeAll(async () => { t = await boot('1'); });
  afterAll(async () => { await t.app.close(); });

  it('previous token inside the window -> 200 with a new pair; the result rotates normally (b)', async () => {
    const a = await t.login();
    const b = cookieOf(await t.refresh(a).expect(200)); // browser never stores b
    const r = await t.refresh(a).expect(200); // reload sends a again: grace
    const c = cookieOf(r);
    expect(r.body.accessToken).toEqual(expect.any(String));
    expect(c).not.toBe(a);
    expect(c).not.toBe(b);
    const d = cookieOf(await t.refresh(c).expect(200));
    expect(d).not.toBe(c);
    await t.refresh(d).expect(200);
  });

  it('grace hit, then the original token again (two generations back) -> family revoked (a)', async () => {
    const a = await t.login();
    await t.refresh(a).expect(200);
    const c = cookieOf(await t.refresh(a).expect(200));
    await t.refresh(a).expect(401);
    await t.refresh(c).expect(401);
  });

  it('previous token reused after its successor was already used -> family revoked', async () => {
    const a = await t.login();
    const b = cookieOf(await t.refresh(a).expect(200));
    const c = cookieOf(await t.refresh(b).expect(200));
    const d = cookieOf(await t.refresh(c).expect(200));
    await t.refresh(c).expect(200); // c is the immediate previous of live d: graced (d retired, e issued)
    await t.refresh(b).expect(401); // b is two back
    await t.refresh(d).expect(401);
  });

  it('two generations back -> 401 and family revoked', async () => {
    const a = await t.login();
    const b = cookieOf(await t.refresh(a).expect(200));
    const c = cookieOf(await t.refresh(b).expect(200));
    await t.refresh(a).expect(401);
    await t.refresh(c).expect(401);
  });

  it('previous token outside the window -> 401 and family revoked', async () => {
    const a = await t.login();
    const b = cookieOf(await t.refresh(a).expect(200));
    await new Promise((r) => setTimeout(r, 1300));
    await t.refresh(a).expect(401);
    await t.refresh(b).expect(401);
  });

  it('logged-out family + previous token -> 401, no new pair (d)', async () => {
    const a = await t.login();
    const b = cookieOf(await t.refresh(a).expect(200));
    await t.http.post('/api/v1/auth/logout').set('Cookie', b).expect(204);
    const r = await t.refresh(a).expect(401);
    expect(([] as string[]).concat(r.headers['set-cookie'] ?? []).some((c) => /^dt_refresh=[^;]+/.test(c) && !/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c))).toBe(false);
    expect(r.body.accessToken).toBeUndefined();
  });
});

describe('refresh grace disabled (0)', () => {
  let t: Awaited<ReturnType<typeof boot>>;
  beforeAll(async () => { t = await boot('0'); });
  afterAll(async () => { await t.app.close(); });

  it('previous token revokes the family as before (c)', async () => {
    const a = await t.login();
    const b = cookieOf(await t.refresh(a).expect(200));
    await t.refresh(a).expect(401);
    await t.refresh(b).expect(401);
  });
});
