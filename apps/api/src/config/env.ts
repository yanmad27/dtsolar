import { createPrivateKey } from 'node:crypto';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';
import { BROWSER_TELEMETRY_DEFAULTS, DEFAULT_DROP_THRESHOLD_PERCENT } from '@dt/shared';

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
  db: { host: string; port: number; name: string; user: string; password: string; poolMax: number; ssl: false | true | 'no-verify' };
  /** Redis must stay on a private network; `password`/`tls` are for managed or shared Redis. */
  redis: { host: string; port: number; password?: string; tls: boolean };
  /** BullMQ key prefix and realtime channel suffix; isolates processes that share one Redis but use different databases. */
  queuePrefix: string;
  jwtSecret: string;
  accessTtlSeconds: number;
  refreshTtlDays: number;
  throttleLimit: number;
  /** Per-IP/min limit on POST /auth/refresh (separate bucket from login/signup). */
  refreshThrottleLimit: number;
  /** Seconds the immediately-previous refresh token stays usable after rotation (0 = off, max 60). */
  refreshGraceSeconds: number;
  /** Organization codes public signup may not claim (upper-case). */
  signupReservedCodes: string[];
  /** Express 'trust proxy' value; false = ignore X-Forwarded-For. */
  trustProxy: boolean | number | string;
  corsOrigin: string[];
  cookieSecure: boolean;
  /** Absolute root for uploaded files; must be outside the source tree. */
  storageRoot: string;
  purgeRetentionDays: number;
  /** Output-drop alert threshold: raise when energy is at least this many % below the trailing 7-day mean (5-90, default 15). */
  alertDropThresholdPercent: number;
  /** 'json' (one JSON object per line; default in production) or 'pretty'. */
  logFormat: 'json' | 'pretty';
  logLevel: 'error' | 'warn' | 'log' | 'debug' | 'verbose';
  /** Persist structured logs to `app_logs` (LOG_PERSIST, default true). */
  logPersist: boolean;
  logRetentionDays: number;
  appVersion: string;
  support: SupportEnv;
  /** Browser telemetry intake (#403). Never throws: bad values fall back to defaults. */
  browserTelemetry: BrowserTelemetryEnv;
  /** AES-256-GCM key (64 hex chars), required for native integrations only. */
  integrationsKey?: string;
  /** SolaX OAuth2 redirect URI registered on the SolaX developer app; identical in authorize and token exchange. */
  solaxRedirectUri: string;
  /** Orphan-file sweep (#16). Fail-safe: dry-run unless explicitly false/0/no/off; bad numbers fall back to defaults. */
  fileSweepDryRun: boolean;
  fileSweepGraceHours: number;
  fileSweepMaxSample: number;
  fileSweepMaxDelete: number;
  /** Raw telemetry retention (#41): days kept (per org clock), rows per delete batch, max batches per org and table per run. Lenient: bad values fall back. */
  /** `off` | `dry-run` (default: log would-delete counts, delete nothing) | `delete`. Strict: anything else (blank, typo, wrong case) is `dry-run`, never `delete`. */
  telemetryRetentionMode: 'off' | 'dry-run' | 'delete';
  telemetryRawRetentionDays: number;
  telemetryRetentionBatchSize: number;
  telemetryRetentionMaxBatches: number;
  /** #15 PR 2. Reclaim blobs of rows soft-deleted beyond the grace period; only an exact `true` (trimmed) enables it, and it still needs fileSweepDryRun=false. */
  fileSweepReclaimDeleted: boolean;
  /** Per-org storage quota in bytes over live file rows; 0 = unlimited. Invalid values fall back to 5 GiB. */
  fileOrgQuotaBytes: number;
  /** Upload rate limit per organization: `fileUploadRateLimit` uploads per `fileUploadRateWindowSeconds`. */
  fileUploadRateLimit: number;
  fileUploadRateWindowSeconds: number;
}

export interface GithubAppEnv {
  appId: string;
  clientId: string;
  installationId: string;
  /** Secret: PEM decoded from GITHUB_APP_PRIVATE_KEY_BASE64. */
  privateKeyPem: string;
  /** Secret: the original base64 value (kept so it can be redacted). */
  privateKeyBase64: string;
}

/** Support chat + bug reports. Nothing here is required; secrets are never logged. */
export interface SupportEnv {
  /** OpenAI-compatible endpoint (https; http on loopback outside production, for tests). AI is on only when both base URL and key are set; otherwise canned/template mode. */
  llmBaseUrl?: string;
  /** Secret. */
  llmApiKey?: string;
  model: string;
  chatPerUserHour: number;
  chatPerOrgHour: number;
  chatGlobalHour: number;
  reportsPerUserDay: number;
  reportsPerOrgDay: number;
  githubIssuesGlobalDay: number;
  /** 0 = demo-org reports are stored but never pushed to GitHub. */
  demoReportsPerOrgDay: number;
  traceWindowMin: number;
  /** Unset = reports stay pending until a token appears. */
  githubToken?: string;
  /** GitHub App credentials; present only when all four GITHUB_APP_* values are set and valid. Takes precedence over githubToken. */
  githubApp?: GithubAppEnv;
  /** Why partial/invalid App config was ignored. Names variables only, never values. Logged once by the worker. */
  githubAppProblem?: string;
  githubRepo: string;
  githubApiUrl: string;
  reportLabels: string[];
  reportRetentionDays: number;
}

function parseTrustProxy(v: string | undefined): boolean | number | string {
  const t = v?.trim();
  if (!t || t === 'false') return false;
  if (t === 'true') return true;
  if (/^\d+$/.test(t)) return Number(t);
  return t; // 'loopback' or a comma-separated CIDR list
}

function boundedInt(e: NodeJS.ProcessEnv, key: string, dflt: number, min: number, max: number): number {
  const raw = e[key];
  if (raw === undefined || raw.trim() === '') return dflt;
  const n = Number(raw.trim());
  if (!/^\d+$/.test(raw.trim()) || n < min || n > max) throw new Error(`${key} must be an integer ${min}-${max}, got "${raw}"`);
  return n;
}

function positiveInt(e: NodeJS.ProcessEnv, key: string, dflt: number): number {
  const raw = e[key];
  if (raw === undefined || raw.trim() === '') return dflt;
  if (!/^\d+$/.test(raw.trim()) || Number(raw) < 1 || !Number.isSafeInteger(Number(raw))) {
    throw new Error(`${key} must be a positive integer, got "${raw}"`);
  }
  return Number(raw);
}

function parseLogFormat(v: string | undefined, nodeEnv: string): 'json' | 'pretty' {
  const t = v?.trim().toLowerCase();
  if (!t) return nodeEnv === 'production' ? 'json' : 'pretty';
  if (t !== 'json' && t !== 'pretty') throw new Error(`LOG_FORMAT must be json or pretty, got "${v}"`);
  return t;
}

const LOG_LEVELS = ['error', 'warn', 'log', 'debug', 'verbose'] as const;
function parseLogLevel(v: string | undefined): AppEnv['logLevel'] {
  const t = v?.trim().toLowerCase();
  if (!t) return 'log';
  if (!(LOG_LEVELS as readonly string[]).includes(t)) throw new Error(`LOG_LEVEL must be one of ${LOG_LEVELS.join('|')}, got "${v}"`);
  return t as AppEnv['logLevel'];
}

function parseDbSsl(v: string | undefined): false | true | 'no-verify' {
  const t = v?.trim().toLowerCase();
  if (!t || t === 'false') return false;
  if (t === 'true') return true;
  if (t === 'no-verify') return 'no-verify';
  throw new Error(`DB_SSL must be true, false or no-verify, got "${v}"`);
}

function parseQueuePrefix(v: string | undefined, dbName: string): string {
  const t = v?.trim();
  const prefix = t || `dtsolar-${dbName}`;
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(prefix)) throw new Error('QUEUE_PREFIX (or DB_NAME when it is unset) may only contain letters, digits, "_", "." and "-" (max 100)');
  return prefix;
}

const GITHUB_APP_KEYS = ['GITHUB_APP_ID', 'GITHUB_APP_CLIENT_ID', 'GITHUB_APP_INSTALLATION_ID', 'GITHUB_APP_PRIVATE_KEY_BASE64'] as const;

/**
 * Pure. All four unset/empty → nothing. All four valid → `app`. Partial or invalid → `problem` (variable names + reason only,
 * never values) and no `app`: the caller falls back to the PAT. Never throws, so a bad value cannot crash-loop production.
 */
export function parseGithubAppEnv(e: NodeJS.ProcessEnv): { app?: GithubAppEnv; problem?: string } {
  const v = Object.fromEntries(GITHUB_APP_KEYS.map((k) => [k, e[k]?.trim() ?? ''])) as Record<(typeof GITHUB_APP_KEYS)[number], string>;
  const set = GITHUB_APP_KEYS.filter((k) => v[k]);
  if (set.length === 0) return {};
  const missing = GITHUB_APP_KEYS.filter((k) => !v[k]);
  if (missing.length) return { problem: `GitHub App config incomplete, missing ${missing.join(', ')}` };
  const bad: string[] = [];
  if (!/^\d{1,20}$/.test(v.GITHUB_APP_ID)) bad.push('GITHUB_APP_ID must be numeric');
  if (!/^[\w.-]{1,100}$/.test(v.GITHUB_APP_CLIENT_ID)) bad.push('GITHUB_APP_CLIENT_ID has an invalid format');
  if (!/^\d{1,20}$/.test(v.GITHUB_APP_INSTALLATION_ID)) bad.push('GITHUB_APP_INSTALLATION_ID must be numeric');
  let pem = '';
  try {
    pem = Buffer.from(v.GITHUB_APP_PRIVATE_KEY_BASE64, 'base64').toString('utf8');
    if (createPrivateKey(pem).asymmetricKeyType !== 'rsa') throw new Error('not rsa');
  } catch {
    bad.push('GITHUB_APP_PRIVATE_KEY_BASE64 is not a base64-encoded RSA private key');
  }
  if (bad.length) return { problem: `GitHub App config invalid: ${bad.join('; ')}` };
  // Key material is non-enumerable so JSON.stringify / spread / console.log of the env can never leak it.
  const app = { appId: v.GITHUB_APP_ID, clientId: v.GITHUB_APP_CLIENT_ID, installationId: v.GITHUB_APP_INSTALLATION_ID } as GithubAppEnv;
  Object.defineProperty(app, 'privateKeyPem', { value: pem, enumerable: false });
  Object.defineProperty(app, 'privateKeyBase64', { value: v.GITHUB_APP_PRIVATE_KEY_BASE64, enumerable: false });
  return { app };
}

/** True when reports can be pushed to GitHub (App or PAT). */
export const githubConfigured = (s: Pick<SupportEnv, 'githubApp' | 'githubToken'>): boolean => !!(s.githubApp || s.githubToken);

function parseSupportEnv(e: NodeJS.ProcessEnv): SupportEnv {
  const str = (k: string): string | undefined => e[k]?.trim() || undefined;
  const matching = (k: string, dflt: string, re: RegExp, what: string): string => {
    const v = str(k) ?? dflt;
    if (!re.test(v)) throw new Error(`${k} must be ${what}`);
    return v;
  };
  const githubApiUrl = str('GITHUB_API_URL') ?? 'https://api.github.com';
  try {
    if (new URL(githubApiUrl).protocol !== 'https:') throw new Error('not https');
  } catch {
    throw new Error('GITHUB_API_URL must be an https URL');
  }
  const githubApp = parseGithubAppEnv(e);
  const llmBaseUrl = str('LLM_BASE_URL');
  if (llmBaseUrl) {
    try {
      const u = new URL(llmBaseUrl);
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
      const devHttp = u.protocol === 'http:' && loopback && e.NODE_ENV !== 'production';
      if (u.username || u.password || u.search || u.hash || (u.protocol !== 'https:' && !devHttp)) throw new Error('bad');
    } catch {
      throw new Error('LLM_BASE_URL must be an https URL without credentials, query or fragment (http only on loopback outside production)');
    }
  }
  const reportLabels = (str('SUPPORT_REPORT_LABELS') ?? 'bug,from-app').split(',').map((s) => s.trim()).filter(Boolean);
  if (reportLabels.length === 0 || reportLabels.some((l) => !/^[\w .:-]{1,50}$/.test(l))) throw new Error('SUPPORT_REPORT_LABELS must be a comma-separated list of labels ([\\w .:-], max 50 chars each)');
  return {
    llmBaseUrl,
    llmApiKey: str('LLM_API_KEY'),
    model: matching('SUPPORT_MODEL', 'gpt-6-luna', /^[A-Za-z0-9][A-Za-z0-9._:/-]{1,79}$/, 'a model id such as gpt-6-luna'),
    chatPerUserHour: boundedInt(e, 'SUPPORT_CHAT_PER_USER_HOUR', 30, 1, 100000),
    chatPerOrgHour: boundedInt(e, 'SUPPORT_CHAT_PER_ORG_HOUR', 100, 1, 100000),
    chatGlobalHour: boundedInt(e, 'SUPPORT_CHAT_GLOBAL_HOUR', 300, 1, 100000),
    reportsPerUserDay: boundedInt(e, 'SUPPORT_REPORTS_PER_USER_DAY', 10, 1, 10000),
    reportsPerOrgDay: boundedInt(e, 'SUPPORT_REPORTS_PER_ORG_DAY', 20, 1, 10000),
    githubIssuesGlobalDay: boundedInt(e, 'SUPPORT_GITHUB_ISSUES_GLOBAL_DAY', 50, 1, 10000),
    demoReportsPerOrgDay: boundedInt(e, 'SUPPORT_DEMO_REPORTS_PER_ORG_DAY', 5, 0, 1000),
    traceWindowMin: boundedInt(e, 'SUPPORT_TRACE_WINDOW_MIN', 30, 1, 240),
    githubToken: str('GITHUB_ISSUES_TOKEN'),
    githubApp: githubApp.app,
    githubAppProblem: githubApp.problem,
    githubRepo: matching('GITHUB_ISSUES_REPO', 'yanmad27/dtsolar', /^(?!\.{1,2}\/)[\w.-]+\/(?!\.{1,2}$)[\w.-]+$/, 'owner/repo (no . or .. segments)'),
    githubApiUrl,
    reportLabels,
    reportRetentionDays: boundedInt(e, 'SUPPORT_REPORT_RETENTION_DAYS', 180, 7, 3650),
  };
}

export const SOLAX_DEFAULT_REDIRECT_URI = 'https://energy-ai.dtsolar.vn/api/v1/integrations/solax/oauth/callback';
/** https only; http://localhost|127.0.0.1 is allowed outside production. No credentials, query or fragment. */
export function parseSolaxRedirectUri(e: NodeJS.ProcessEnv): string {
  const v = e.SOLAX_OAUTH_REDIRECT_URI?.trim() || SOLAX_DEFAULT_REDIRECT_URI;
  try {
    const u = new URL(v);
    const devHttp = u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname) && (e.NODE_ENV ?? 'development') !== 'production';
    if ((u.protocol !== 'https:' && !devHttp) || u.username || u.password || u.search || u.hash) throw new Error('bad');
  } catch { throw new Error('SOLAX_OAUTH_REDIRECT_URI must be an https URL (http://localhost allowed outside production) without credentials, query or fragment'); }
  return v;
}

function parseBool(e: NodeJS.ProcessEnv, key: string, dflt: boolean): boolean {
  const t = e[key]?.trim().toLowerCase();
  if (!t) return dflt;
  if (t !== 'true' && t !== 'false') throw new Error(`${key} must be true or false, got "${e[key]}"`);
  return t === 'true';
}

/** Never throws: unset/invalid/out-of-range values fall back to the default. */
function lenientInt(v: string | undefined, def: number, min: number, max: number): number {
  const n = v === undefined || v.trim() === '' ? NaN : Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : def;
}

function parseRetentionMode(v: string | undefined): 'off' | 'dry-run' | 'delete' {
  const t = v?.trim(); // exact match after trim: no case folding, so DELETE / Delete / OFF are dry-run
  return t === 'off' || t === 'delete' ? t : 'dry-run';
}

export function readEnv(e: NodeJS.ProcessEnv = process.env): AppEnv {
  const integrationsKey = e.INTEGRATIONS_ENCRYPTION_KEY?.trim() || undefined;
  const solaxRedirectUri = parseSolaxRedirectUri(e);
  if (integrationsKey && !/^[a-f0-9]{64}$/i.test(integrationsKey)) throw new Error('INTEGRATIONS_ENCRYPTION_KEY must be 64 hex characters');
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
      host: e.DB_HOST ?? '127.0.0.1', port: Number(e.DB_PORT ?? 5432),
      name: need('DB_NAME'), user: need('DB_USER'), password: need('DB_PASSWORD'),
      poolMax: boundedInt(e, 'DB_POOL_MAX', 10, 1, 200), ssl: parseDbSsl(e.DB_SSL),
    },
    redis: {
      host: e.REDIS_HOST ?? '127.0.0.1', port: Number(e.REDIS_PORT ?? 6379),
      password: e.REDIS_PASSWORD?.trim() || undefined, tls: (e.REDIS_TLS ?? 'false').trim() === 'true',
    },
    queuePrefix: parseQueuePrefix(e.QUEUE_PREFIX, need('DB_NAME')),
    jwtSecret,
    accessTtlSeconds: Number(e.JWT_EXPIRES_IN_SECONDS ?? 900),
    refreshTtlDays: Number(e.REFRESH_TTL_DAYS ?? 7),
    trustProxy: parseTrustProxy(e.TRUST_PROXY),
    signupReservedCodes: (e.SIGNUP_RESERVED_CODES ?? 'DTSOLAR,DEMO2,ADMIN,SYSTEM,DEMO,ROOT,API').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
    throttleLimit: positiveInt(e, 'AUTH_THROTTLE_LIMIT', 10),
    refreshThrottleLimit: positiveInt(e, 'AUTH_REFRESH_THROTTLE_LIMIT', 60),
    refreshGraceSeconds: boundedInt(e, 'AUTH_REFRESH_GRACE_SECONDS', 15, 0, 60),
    corsOrigin: (e.CORS_ORIGIN ?? 'http://localhost:3000').split(',').map((s) => s.trim()),
    storageRoot: e.STORAGE_ROOT?.trim() ? resolve(e.STORAGE_ROOT.trim()) : resolve(homedir(), '.dt-energy/storage'),
    purgeRetentionDays: positiveInt(e, 'PURGE_RETENTION_DAYS', 7),
    alertDropThresholdPercent: boundedInt(e, 'ALERT_DROP_THRESHOLD_PERCENT', DEFAULT_DROP_THRESHOLD_PERCENT, 5, 90),
    logFormat: parseLogFormat(e.LOG_FORMAT, nodeEnv),
    logLevel: parseLogLevel(e.LOG_LEVEL),
    logPersist: parseBool(e, 'LOG_PERSIST', true),
    logRetentionDays: boundedInt(e, 'LOG_RETENTION_DAYS', 14, 1, 365),
    appVersion: ((v) => { if (!/^[\w.+-]{1,40}$/.test(v)) throw new Error('APP_VERSION must match [\\w.+-]{1,40}'); return v; })(e.APP_VERSION?.trim() || 'unknown'),
    support: parseSupportEnv(e),
    browserTelemetry: parseBrowserTelemetryEnv(e),
    integrationsKey,
    solaxRedirectUri,
    cookieSecure: (e.COOKIE_SECURE ?? String(nodeEnv === 'production')) === 'true',
    fileSweepDryRun: !['false', '0', 'no', 'off'].includes(e.FILE_SWEEP_DRY_RUN?.trim().toLowerCase() ?? ''),
    fileSweepGraceHours: lenientInt(e.FILE_SWEEP_GRACE_HOURS, 24, 1, 24 * 365),
    fileSweepMaxSample: lenientInt(e.FILE_SWEEP_MAX_SAMPLE, 20, 0, 200),
    fileSweepMaxDelete: lenientInt(e.FILE_SWEEP_MAX_DELETE, 1000, 0, 100_000),
    telemetryRetentionMode: parseRetentionMode(e.TELEMETRY_RETENTION_MODE),
    telemetryRawRetentionDays: lenientInt(e.TELEMETRY_RAW_RETENTION_DAYS, 30, 1, 3650),
    telemetryRetentionBatchSize: lenientInt(e.TELEMETRY_RETENTION_BATCH_SIZE, 5000, 100, 100_000),
    telemetryRetentionMaxBatches: lenientInt(e.TELEMETRY_RETENTION_MAX_BATCHES, 200, 1, 10_000),
    fileSweepReclaimDeleted: e.FILE_SWEEP_RECLAIM_DELETED?.trim() === 'true',
    fileOrgQuotaBytes: lenientInt(e.FILE_ORG_QUOTA_BYTES, 5 * 1024 ** 3, 0, Number.MAX_SAFE_INTEGER),
    fileUploadRateLimit: lenientInt(e.FILE_UPLOAD_RATE_LIMIT, 60, 1, 100_000),
    fileUploadRateWindowSeconds: lenientInt(e.FILE_UPLOAD_RATE_WINDOW_SECONDS, 60, 1, 86_400),
  };
}

export interface BrowserTelemetryEnv {
  /** Kill switch (BROWSER_TELEMETRY_ENABLED, default on): off = the endpoint answers 204 and does nothing. */
  enabled: boolean;
  /** Requests (not events) per user per minute; empty and rejected batches count. */
  perUserRequestsPerMinute: number;
  perUserPerMinute: number;
  perOrgPerMinute: number;
  perOrgPerDay: number;
  globalPerMinute: number;
  globalPerDay: number;
  /** Share of page_load events kept, 0-100. */
  pageLoadSamplePercent: number;
}

function parseBrowserTelemetryEnv(e: NodeJS.ProcessEnv): BrowserTelemetryEnv {
  const d = BROWSER_TELEMETRY_DEFAULTS;
  return {
    enabled: !['false', '0', 'no', 'off'].includes(e.BROWSER_TELEMETRY_ENABLED?.trim().toLowerCase() ?? ''),
    perUserRequestsPerMinute: lenientInt(e.BROWSER_TELEMETRY_USER_REQ_PER_MIN, d.perUserRequestsPerMinute, 1, 100_000),
    perOrgPerDay: lenientInt(e.BROWSER_TELEMETRY_ORG_PER_DAY, d.perOrgPerDay, 1, 100_000_000),
    perUserPerMinute: lenientInt(e.BROWSER_TELEMETRY_USER_PER_MIN, d.perUserPerMinute, 1, 1_000_000),
    perOrgPerMinute: lenientInt(e.BROWSER_TELEMETRY_ORG_PER_MIN, d.perOrgPerMinute, 1, 1_000_000),
    globalPerMinute: lenientInt(e.BROWSER_TELEMETRY_GLOBAL_PER_MIN, d.globalPerMinute, 1, 10_000_000),
    globalPerDay: lenientInt(e.BROWSER_TELEMETRY_GLOBAL_PER_DAY, d.globalPerDay, 1, 1_000_000_000),
    pageLoadSamplePercent: lenientInt(e.BROWSER_TELEMETRY_PAGE_LOAD_SAMPLE_PERCENT, Math.round(d.pageLoadSampleRate * 100), 0, 100),
  };
}

/** Observability (#302). Never throws: a bad value falls back to its default so telemetry can never stop the app from booting. */
export interface ObservabilityEnv {
  enabled: boolean;
  /** OTLP/HTTP base (VictoriaTraces: `<host>:10428/insert/opentelemetry`); `/v1/traces` is appended. */
  otlpEndpoint: string;
  /** VictoriaLogs base URL; the JSON-lines path `/insert/jsonline` is appended. */
  victoriaLogsUrl: string;
  /** Base service name; the process role is appended (`dtsolar-api`, `dtsolar-worker`). */
  serviceName: string;
  /** Per-request timeout for every export (ms). */
  exportTimeoutMs: number;
  /** Max spans / log records held in memory per exporter; the oldest are dropped beyond it. */
  queueMax: number;
  /** Give scheduled/repeatable BullMQ jobs (no trace carrier) a root span. Default on. */
  traceScheduledJobs: boolean;
  /** Resource `service.version` (APP_VERSION, `unknown` if unset or malformed). */
  serviceVersion: string;
  /** Resource `deployment.environment` (NODE_ENV, `development` if unset or malformed). */
  deploymentEnvironment: string;
}

export function readObservabilityEnv(e: NodeJS.ProcessEnv = process.env): ObservabilityEnv {
  const url = (k: string, dflt: string): string => {
    const v = e[k]?.trim().replace(/\/+$/, '');
    if (!v) return dflt;
    try { const u = new URL(v); return u.protocol === 'http:' || u.protocol === 'https:' ? v : dflt; } catch { return dflt; }
  };
  return {
    enabled: ['true', '1', 'yes', 'on'].includes(e.OBSERVABILITY_ENABLED?.trim().toLowerCase() ?? ''),
    otlpEndpoint: url('OTEL_EXPORTER_OTLP_ENDPOINT', 'http://127.0.0.1:10428/insert/opentelemetry'),
    victoriaLogsUrl: url('VICTORIALOGS_URL', 'http://127.0.0.1:9428'),
    serviceName: /^[\w.-]{1,60}$/.test(e.OTEL_SERVICE_NAME?.trim() ?? '') ? (e.OTEL_SERVICE_NAME as string).trim() : 'dtsolar',
    exportTimeoutMs: lenientInt(e.OTEL_EXPORT_TIMEOUT_MS, 2000, 100, 30_000),
    queueMax: lenientInt(e.OTEL_QUEUE_MAX, 2048, 16, 100_000),
    serviceVersion: /^[\w.+-]{1,40}$/.test(e.APP_VERSION?.trim() ?? '') ? (e.APP_VERSION as string).trim() : 'unknown',
    deploymentEnvironment: /^[\w.-]{1,40}$/.test(e.NODE_ENV?.trim() ?? '') ? (e.NODE_ENV as string).trim() : 'development',
    traceScheduledJobs: !['false', '0', 'no', 'off'].includes(e.OTEL_TRACE_SCHEDULED_JOBS?.trim().toLowerCase() ?? ''),
  };
}
