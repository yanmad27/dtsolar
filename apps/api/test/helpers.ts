import type Redis from 'ioredis';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { DataSource } from 'typeorm';

export const loginToken = async (app: INestApplication, org: string, email: string): Promise<string> => {
  const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({ organizationCode: org, email, password: 'demo123' }).expect(200);
  return res.body.accessToken as string;
};
export const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

/** Deletes ONLY this test file's own BullMQ keys (`<QUEUE_PREFIX>:*`). Never widen the pattern: Redis is shared with other lanes. */
export async function purgeOwnQueueKeys(redis: Redis, prefix: string): Promise<void> {
  if (!/^jest-\d+-[a-z0-9-]+$/.test(prefix)) return; // refuse anything that is not a per-file test prefix
  let cursor = '0';
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', `${prefix}:*`, 'COUNT', 200);
    if (keys.length) await redis.del(...keys);
    cursor = next;
  } while (cursor !== '0');
}

/**
 * #183: dashboard/customer-summary snapshots are capped at the org's `now` (Node wall clock) while `created_at` comes from the DB
 * clock (DEFAULT CURRENT_TIMESTAMP(6)). When the DB clock runs ahead of Node (fresh Docker VM), rows the test just inserted are "in
 * the future" and silently drop out of the KPI counts. Freezing a test org's business clock a day ahead of the DB clock makes those
 * counts independent of the clock offset. Touches only the org the test itself created.
 */
export async function pinOrgClockAhead(ds: DataSource, organizationCode: string): Promise<void> {
  await ds.query('UPDATE organizations SET demo_now = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 DAY) WHERE code = ?', [organizationCode]);
}
