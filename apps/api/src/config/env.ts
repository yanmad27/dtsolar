import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';

/** Loads .env from cwd or the repo root (npm workspaces run with cwd=apps/api). Real env wins. */
export function loadEnv(): void {
  for (const p of ['.env', '../../.env']) {
    const f = resolve(process.cwd(), p);
    if (existsSync(f)) {
      loadDotenv({ path: f });
      return;
    }
  }
}

export interface AppEnv {
  nodeEnv: string;
  port: number;
  db: { host: string; port: number; name: string; user: string; password: string };
  redis: { host: string; port: number };
  jwtSecret: string;
  accessTtlSeconds: number;
  refreshTtlDays: number;
  throttleLimit: number;
  corsOrigin: string[];
  cookieSecure: boolean;
}

export function readEnv(e: NodeJS.ProcessEnv = process.env): AppEnv {
  const need = (k: string): string => {
    const v = e[k];
    if (!v) throw new Error(`Missing env ${k} (copy .env.example to .env)`);
    return v;
  };
  const nodeEnv = e.NODE_ENV ?? 'development';
  const jwtSecret = need('JWT_SECRET');
  if (nodeEnv === 'production' && (jwtSecret.length < 32 || /dev|change|secret|placeholder|example|password|test/i.test(jwtSecret))) {
    throw new Error('JWT_SECRET must be a random value of at least 32 chars in production');
  }
  return {
    nodeEnv,
    port: Number(e.PORT ?? 3001),
    db: {
      host: e.DB_HOST ?? '127.0.0.1', port: Number(e.DB_PORT ?? 3306),
      name: need('DB_NAME'), user: need('DB_USER'), password: need('DB_PASSWORD'),
    },
    redis: { host: e.REDIS_HOST ?? '127.0.0.1', port: Number(e.REDIS_PORT ?? 6379) },
    jwtSecret,
    accessTtlSeconds: Number(e.JWT_EXPIRES_IN_SECONDS ?? 900),
    refreshTtlDays: Number(e.REFRESH_TTL_DAYS ?? 7),
    throttleLimit: Number(e.AUTH_THROTTLE_LIMIT ?? 10),
    corsOrigin: (e.CORS_ORIGIN ?? 'http://localhost:3000').split(',').map((s) => s.trim()),
    cookieSecure: (e.COOKIE_SECURE ?? String(nodeEnv === 'production')) === 'true',
  };
}
