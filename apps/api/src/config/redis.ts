import type { AppEnv } from './env';

/** Connection options shared by every Redis client (ioredis and BullMQ): host, port, optional password and TLS. */
export const redisOptions = (r: AppEnv['redis']) => ({
  host: r.host, port: r.port,
  ...(r.password ? { password: r.password } : {}),
  ...(r.tls ? { tls: {} } : {}),
});
