import type Redis from 'ioredis';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';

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
