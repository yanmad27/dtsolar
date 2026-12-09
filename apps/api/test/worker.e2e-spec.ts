import 'reflect-metadata';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Queue, QueueEvents } from 'bullmq';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { loadEnv, readEnv } from '../src/config/env';
import { runSeed } from '../src/database/seeds/seed';
import { JOB_PURGE_REFRESH_TOKENS, MAINTENANCE_QUEUE, type PurgeRefreshTokensResult } from '../src/queue/queue.constants';
import { bearer, loginToken } from './helpers';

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
  ds = api.get(DataSource);
  await runSeed(ds);
  worker = await NestFactory.createApplicationContext(WorkerModule, { logger: false });
  const { redis } = readEnv();
  const connection = { host: redis.host, port: redis.port };
  queue = new Queue(MAINTENANCE_QUEUE, { connection });
  events = new QueueEvents(MAINTENANCE_QUEUE, { connection });
  await events.waitUntilReady();
});
afterAll(async () => {
  await ds.query("DELETE FROM refresh_tokens WHERE token_hash LIKE 'test-purge-%'");
  await events?.close();
  await queue?.close();
  await worker?.close();
  await api?.close();
});

describe('worker maintenance.purge-refresh-tokens', () => {
  it('consumes the job and deletes only old expired/revoked tokens', async () => {
    const [{ id: orgId, uid }] = await ds.query('SELECT o.id, u.id AS uid FROM organizations o JOIN users u ON u.organization_id = o.id WHERE o.code = ? LIMIT 1', ['DTSOLAR']);
    const fam = await ds.query('INSERT INTO refresh_token_families (organization_id, user_id) VALUES (?, ?)', [orgId, uid]);
    const day = 86_400_000;
    const at = (d: number) => new Date(Date.now() + d * day);
    const rows: [string, Date, Date | null][] = [
      ['test-purge-old-expired', at(-30), null],
      ['test-purge-old-revoked', at(5), at(-30)],
      ['test-purge-recent-expired', at(-1), null],
      ['test-purge-active', at(5), null],
    ];
    for (const [h, exp, rev] of rows) {
      await ds.query('INSERT INTO refresh_tokens (organization_id, user_id, family_id, token_hash, expires_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?)', [orgId, uid, fam.insertId, h, exp, rev]);
    }
    const job = await queue.add(JOB_PURGE_REFRESH_TOKENS, { retentionDays: 7 });
    const result = (await job.waitUntilFinished(events, 20000)) as PurgeRefreshTokensResult;
    expect(result.deleted).toBeGreaterThanOrEqual(2);
    const left: { token_hash: string }[] = await ds.query("SELECT token_hash FROM refresh_tokens WHERE token_hash LIKE 'test-purge-%'");
    expect(left.map((r) => r.token_hash).sort()).toEqual(['test-purge-active', 'test-purge-recent-expired']);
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
