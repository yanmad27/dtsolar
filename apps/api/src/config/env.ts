import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, resolve } from 'node:path';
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
  /** Organization codes public signup may not claim (upper-case). */
  signupReservedCodes: string[];
  /** Express 'trust proxy' value; false = ignore X-Forwarded-For. */
  trustProxy: boolean | number | string;
  corsOrigin: string[];
  cookieSecure: boolean;
  /** Absolute root for uploaded files; must be outside the source tree. */
  storageRoot: string;
  purgeRetentionDays: number;
}

function parseTrustProxy(v: string | undefined): boolean | number | string {
  const t = v?.trim();
  if (!t || t === 'false') return false;
  if (t === 'true') return true;
  if (/^\d+$/.test(t)) return Number(t);
  return t; // 'loopback' or a comma-separated CIDR list
}

function positiveInt(e: NodeJS.ProcessEnv, key: string, dflt: number): number {
  const raw = e[key];
  if (raw === undefined || raw.trim() === '') return dflt;
  if (!/^\d+$/.test(raw.trim()) || Number(raw) < 1 || !Number.isSafeInteger(Number(raw))) {
    throw new Error(`${key} must be a positive integer, got "${raw}"`);
  }
  return Number(raw);
}

export function readEnv(e: NodeJS.ProcessEnv = process.env): AppEnv {
  const need = (k: string): string => {
    const v = e[k];
    if (!v) throw new Error(`Missing env ${k} (copy .env.example to .env)`);
    return v;
  };
  if (e.STORAGE_ROOT?.trim() && !isAbsolute(e.STORAGE_ROOT.trim())) throw new Error('STORAGE_ROOT must be an absolute path');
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
    trustProxy: parseTrustProxy(e.TRUST_PROXY),
    signupReservedCodes: (e.SIGNUP_RESERVED_CODES ?? 'DTSOLAR,DEMO2,ADMIN,SYSTEM,DEMO,ROOT,API').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
    throttleLimit: positiveInt(e, 'AUTH_THROTTLE_LIMIT', 10),
    corsOrigin: (e.CORS_ORIGIN ?? 'http://localhost:3000').split(',').map((s) => s.trim()),
    storageRoot: e.STORAGE_ROOT?.trim() ? resolve(e.STORAGE_ROOT.trim()) : resolve(homedir(), '.dt-energy/storage'),
    purgeRetentionDays: positiveInt(e, 'PURGE_RETENTION_DAYS', 7),
    cookieSecure: (e.COOKIE_SECURE ?? String(nodeEnv === 'production')) === 'true',
  };
}
