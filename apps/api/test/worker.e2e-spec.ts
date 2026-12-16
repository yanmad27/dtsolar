import 'reflect-metadata';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Queue, QueueEvents } from 'bullmq';
import { createHash } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { loadEnv, readEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { JOB_PURGE_REFRESH_TOKENS, MAINTENANCE_QUEUE, type PurgeRefreshTokensResult } from '../src/queue/queue.constants';
import Redis from 'ioredis';
import { bearer, loginToken, purgeOwnQueueKeys } from './helpers';

loadEnv();
let api: INestApplication;
let worker: INestApplicationContext;
let ds: DataSource;
let queue: Queue;
let events: QueueEvents;

beforeAll(async () => {
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  const { WorkerModule } = await import('../src/worker.module');
  api = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication();
  setupApp(api);
  await api.init();
  await api.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  ds = api.get(DataSource);
  await runSeed(ds);
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  const { redis, queuePrefix } = readEnv();
  const connection = { host: redis.host, port: redis.port };
  queue = new Queue(MAINTENANCE_QUEUE, { connection, prefix: queuePrefix });
  events = new QueueEvents(MAINTENANCE_QUEUE, { connection, prefix: queuePrefix });
  await events.waitUntilReady();
});
afterAll(async () => {
  await ds.query("DELETE FROM refresh_tokens WHERE token_hash LIKE 'test-purge-%'");
  await ds.query('DELETE FROM refresh_token_families f WHERE NOT EXISTS (SELECT 1 FROM refresh_tokens t WHERE t.family_id = f.id)');
  await events?.close();
  await queue?.close();
  await worker?.close();
  await api?.close();
  const raw = new Redis({ host: readEnv().redis.host, port: readEnv().redis.port });
  await purgeOwnQueueKeys(raw, readEnv().queuePrefix);
  raw.disconnect();
});

describe('worker maintenance.purge-refresh-tokens', () => {
  const DAY = 86_400_000;
  const at = (d: number) => new Date(Date.now() + d * DAY);
  const run = async (retentionDays = 7) => {
    const job = await queue.add(JOB_PURGE_REFRESH_TOKENS, { retentionDays });
    return (await job.waitUntilFinished(events, 20000)) as PurgeRefreshTokensResult;
  };
  const ids = async () => (await ds.query(`SELECT o.id AS "orgId", u.id AS uid FROM organizations o JOIN users u ON u.organization_id = o.id WHERE o.code = 'DTSOLAR' LIMIT 1`))[0];
  const family = async (revokedAt: Date | null, createdAt: Date) => {
    const { orgId, uid } = await ids();
    return (await ds.query('INSERT INTO refresh_token_families (organization_id, user_id, revoked_at, created_at) VALUES ($1, $2, $3, $4) RETURNING id', [orgId, uid, revokedAt, createdAt]))[0].id as string;
  };
  const token = async (fam: string, hash: string, exp: Date, rev: Date | null) => {
    const { orgId, uid } = await ids();
    await ds.query('INSERT INTO refresh_tokens (organization_id, user_id, family_id, token_hash, expires_at, revoked_at) VALUES ($1, $2, $3, $4, $5, $6)', [orgId, uid, fam, hash, exp, rev]);
  };
  const left = async () => (await ds.query("SELECT rtrim(token_hash) AS token_hash FROM refresh_tokens WHERE token_hash LIKE 'test-purge-%'")).map((r: { token_hash: string }) => r.token_hash).sort();

  it('purges only dead old families (tokens + family rows), never tombstones of a live family', async () => {
    const deadRevoked = await family(at(-30), at(-40));
    await token(deadRevoked, 'test-purge-dead-revoked', at(5), at(-30));
    const deadExpired = await family(null, at(-40));
    await token(deadExpired, 'test-purge-dead-expired-a', at(-30), at(-35));
    await token(deadExpired, 'test-purge-dead-expired-b', at(-20), null);
    const recentRevoked = await family(at(-1), at(-40));
    await token(recentRevoked, 'test-purge-recent-revoked', at(5), at(-1));
    const live = await family(null, at(-40)); // old rotated tombstone + a usable token
    await token(live, 'test-purge-live-tombstone', at(-20), at(-30));
    await token(live, 'test-purge-live-active', at(5), null);
    const result = await run();
    expect(result.deleted).toBeGreaterThanOrEqual(3);
    expect(result.families).toBeGreaterThanOrEqual(2);
    expect(await left()).toEqual(['test-purge-live-active', 'test-purge-live-tombstone', 'test-purge-recent-revoked']);
    const fams: { id: string }[] = await ds.query('SELECT id FROM refresh_token_families WHERE id = ANY($1::bigint[])', [[deadRevoked, deadExpired, recentRevoked, live]]);
    expect(fams.map((f) => f.id).sort()).toEqual([recentRevoked, live].sort());
  });

  it('replay detection survives a purge: replaying a rotated token still revokes the live one', async () => {
    const http = request(api.getHttpServer());
    const cookieOf = (r: request.Response) => ([] as string[]).concat(r.headers['set-cookie'] ?? []).find((c) => c.startsWith('dt_refresh='))!.split(';')[0];
    const first = cookieOf(await http.post('/api/v1/auth/login').send({ organizationCode: 'DTSOLAR', email: 'tech@dtsolar.vn', password: 'demo123' }).expect(200));
    const second = cookieOf(await http.post('/api/v1/auth/refresh').set('Cookie', first).expect(200));
    const third = cookieOf(await http.post('/api/v1/auth/refresh').set('Cookie', second).expect(200));
    // Age the rotated tombstones far beyond retention; the family itself stays active (third is live).
    for (const c of [first, second]) {
      const hash = createHash('sha256').update(c.split('=')[1]).digest('hex');
      await ds.query('UPDATE refresh_tokens SET revoked_at = $1, expires_at = $2 WHERE token_hash = $3', [at(-30), at(-20), hash]);
    }
    await run(1);
    const survivors = await ds.query('SELECT COUNT(*) AS n FROM refresh_tokens WHERE token_hash IN ($1, $2)', ['first', 'second'].map((k) => createHash('sha256').update((k === 'first' ? first : second).split('=')[1]).digest('hex')));
    expect(Number(survivors[0].n)).toBe(2); // tombstones of a live family survive the purge
    await http.post('/api/v1/auth/refresh').set('Cookie', first).expect(401); // replay of an old rotated token
    await http.post('/api/v1/auth/refresh').set('Cookie', third).expect(401); // live token revoked with the family
  });

  it('API enqueue endpoint: OWNER 202 with jobId, MANAGER 403, anonymous 401', async () => {
    const http = request(api.getHttpServer());
    const owner = await loginToken(api, 'DTSOLAR', 'admin@dtsolar.vn');
    const manager = await loginToken(api, 'DTSOLAR', 'manager@dtsolar.vn');
    const ok = await http.post('/api/v1/maintenance/jobs/purge-refresh-tokens').set(bearer(owner)).send({ retentionDays: 30 }).expect(202);
    const job = await queue.getJob(ok.body.jobId);
    expect(await job!.waitUntilFinished(events, 20000)).toMatchObject({ deleted: expect.any(Number) });
    await http.post('/api/v1/maintenance/jobs/purge-refresh-tokens').set(bearer(manager)).expect(403);
    await http.post('/api/v1/maintenance/jobs/purge-refresh-tokens').expect(401);
  });
});
