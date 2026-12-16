import 'reflect-metadata';
import { createHash, createVerify, generateKeyPairSync } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Redis from 'ioredis';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { runSeed } from '../src/database/seeds/seed';
import { APP_ENV } from '../src/config/config.module';
import { loadEnv, readEnv, type AppEnv, type GithubAppEnv } from '../src/config/env';
import { redisOptions } from '../src/config/redis';
import { AppAuth, REFRESH_MARGIN_MS, signAppJwt } from '../src/modules/support/reports/github-auth.provider';
import { GithubError } from '../src/modules/support/reports/github.error';
import { GithubClient } from '../src/modules/support/reports/github.client';
import { SupportIssueService } from '../src/modules/support/reports/support-issue.service';
import { tokenFingerprint } from '../src/modules/support/reports/support-reports.service';
import { SupportProcessor } from '../src/modules/support/reports/support.processor';
import { JOB_CREATE_ISSUE } from '../src/modules/support/reports/support.queue';
import { bearer, loginToken, purgeOwnQueueKeys } from './helpers';
import { FakeGithub } from './support-reports.fake-github';

loadEnv();
process.env.LOG_LEVEL = 'log';
process.env.LOG_FORMAT = 'json';

const PAT = `ghp_${'Zq8'.repeat(12)}`;
const D = 'H2APPTEST';
const APP_ID = '424242';
const INSTALLATION_ID = '987654';
const SLUG = 'dtsolar-support';
const rnd = () => Math.random().toString(36).slice(2, 10);
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const B64 = Buffer.from(PEM).toString('base64');
const appFp = createHash('sha256').update(`app:${APP_ID}:${INSTALLATION_ID}:${createHash('sha256').update(PEM).digest('hex')}`).digest('hex').slice(0, 8);

let app: INestApplication;
let ds: DataSource;
let env: AppEnv;
let gh: GithubClient;
let issues: SupportIssueService;
let processor: SupportProcessor;
let tokA: string;
const fake = new FakeGithub();

const row = async (id: string) => (await ds.query('SELECT * FROM support_reports WHERE id = $1', [id]))[0];
const orgOf = async (id: string) => String((await row(id)).organization_id);
const runJob = async (id: string, attemptsMade = 0) =>
  processor.run({ id: `t-${id}-${attemptsMade}`, name: JOB_CREATE_ISSUE, data: { reportId: id, organizationId: await orgOf(id) }, attemptsMade, opts: { attempts: 5 } } as never);
/** Created while GitHub is unconfigured, so the row stays `pending` and nothing is enqueued; the tests then run the job by hand. */
const pendingReport = async (description = `${D} ${rnd()} nút lưu không hoạt động`): Promise<string> => {
  expect(!!(env.support.githubToken || env.support.githubApp)).toBe(false);
  const r = await request(app.getHttpServer()).post('/api/v1/support/reports').set(bearer(tokA)).send({ route: '/dashboard', includeDiagnostics: false, description }).expect(202);
  return r.body.id as string;
};
const appCfg = (over: Partial<GithubAppEnv> = {}): GithubAppEnv => ({ appId: APP_ID, clientId: 'Iv1.fakeclientid', installationId: INSTALLATION_ID, privateKeyPem: PEM, privateKeyBase64: B64, ...over });
/** App mode against the fake: a fresh config object means a fresh AppAuth (empty token cache). */
const useApp = (): AppAuth => {
  fake.app = { id: APP_ID, installationId: INSTALLATION_ID, slug: SLUG, publicKey };
  env.support.githubToken = undefined;
  env.support.githubApp = appCfg();
  return gh.auth.current as AppAuth;
};
const usePat = () => { fake.app = undefined; env.support.githubApp = undefined; env.support.githubToken = PAT; };
const allRendered = () => [...fake.issues.map((i) => i.title + '\n' + i.body), ...fake.comments.map((c) => c.body)].join('\n=====\n');

beforeAll(async () => {
  await fake.start();
  const base = readEnv();
  env = { ...base, support: { ...base.support, githubApiUrl: fake.url, githubToken: undefined, githubApp: undefined, reportsPerUserDay: 100000, reportsPerOrgDay: 100000, githubIssuesGlobalDay: 100000, demoReportsPerOrgDay: 100000, reportLabels: ['bug', 'from-app'] } };
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  const { SupportWorkerModule } = await import('../src/modules/support/reports/support-worker.module');
  app = (await Test.createTestingModule({ imports: [AppModule, SupportWorkerModule] }).overrideProvider(APP_ENV).useValue(env).compile()).createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1');
  ds = app.get(DataSource);
  await runSeed(ds);
  gh = app.get(GithubClient, { strict: false });
  gh.writeGapMs = 0;
  issues = app.get(SupportIssueService, { strict: false });
  processor = app.get(SupportProcessor, { strict: false });
  await ds.query("DELETE FROM support_reports WHERE description LIKE 'H2APPTEST%'");
  tokA = await loginToken(app, 'DTSOLAR', 'tech@dtsolar.vn');
});
afterAll(async () => {
  await ds?.query("DELETE FROM support_reports WHERE description LIKE 'H2APPTEST%'");
  await app?.close();
  await fake.stop();
  const raw = new Redis(redisOptions(readEnv().redis));
  try { await purgeOwnQueueKeys(raw, process.env.QUEUE_PREFIX!); } finally { raw.disconnect(); }
});
beforeEach(() => { fake.reset(); env.support.githubToken = undefined; env.support.githubApp = undefined; gh.writeGapMs = 0; });

describe('App JWT', () => {
  it('is RS256 with iss/iat/exp as designed and verifies with the public key', () => {
    const now = Date.now();
    const jwt = signAppJwt(APP_ID, PEM, now);
    const [h, p, s] = jwt.split('.');
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' });
    const claims = JSON.parse(Buffer.from(p, 'base64url').toString());
    expect(claims).toEqual({ iat: Math.floor(now / 1000) - 60, exp: Math.floor(now / 1000) + 540, iss: APP_ID });
    expect(createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true);
    expect(createVerify('RSA-SHA256').update(`${h}.${p}x`).verify(publicKey, Buffer.from(s, 'base64url'))).toBe(false);
    expect(jwt).not.toMatch(/[+/=]/); // base64url
  });
});

describe('GitHub App mode', () => {
  it('creates the issue with an installation token, narrowed to the repo; the author is the bot', async () => {
    const id = await pendingReport();
    const auth = useApp();
    expect(await runJob(id)).toBe('created');
    expect(fake.issues).toHaveLength(1);
    expect(fake.issues[0].login).toBe(`${SLUG}[bot]`);
    expect(fake.mintBodies).toEqual([{ repositories: ['dtsolar'], permissions: { issues: 'write' } }]);
    const apiCalls = fake.requests.filter((q) => !q.path.startsWith('/app'));
    expect(apiCalls.length).toBeGreaterThan(0);
    for (const q of apiCalls) { expect(q.auth).toMatch(/^Bearer ghs_fake/); expect(q.ua).toBe('dtsolar-support'); }
    expect(fake.requests.some((q) => q.path === '/user')).toBe(false); // installation tokens cannot call /user
    expect(fake.jwtClaims.every((c) => c.iss === APP_ID)).toBe(true);
    expect(auth.mints).toBe(1);
    expect(await row(id)).toMatchObject({ status: 'created', issue_number: fake.issues[0].number });
  });

  it('caches the token: two creates, one mint', async () => {
    const [a, b] = [await pendingReport(), await pendingReport()];
    const auth = useApp();
    expect(await runJob(a)).toBe('created');
    expect(await runJob(b)).toBe('created');
    expect(fake.issues).toHaveLength(2);
    expect(fake.mintBodies).toHaveLength(1);
    expect(auth.mints).toBe(1);
  });

  it('refreshes when less than the margin remains (injectable clock)', async () => {
    const [a, b, c] = [await pendingReport(), await pendingReport(), await pendingReport()];
    const auth = useApp();
    await runJob(a);
    const t0 = Date.now();
    auth.clock = () => t0 + 3_600_000 - REFRESH_MARGIN_MS - 1000; // still 5 min + 1 s left: cached
    await runJob(b);
    expect(fake.mintBodies).toHaveLength(1);
    auth.clock = () => t0 + 3_600_000 - REFRESH_MARGIN_MS + 1000; // inside the margin: re-mint
    expect(await runJob(c)).toBe('created');
    expect(fake.mintBodies).toHaveLength(2);
    expect(fake.issues).toHaveLength(3);
  });

  it('single-flight: concurrent callers share one mint', async () => {
    const auth = useApp();
    fake.mintDelayMs = 150;
    const headers = await Promise.all(Array.from({ length: 6 }, () => auth.getAuthHeader()));
    expect(new Set(headers).size).toBe(1);
    expect(fake.mintBodies).toHaveLength(1);
    const slugs = await Promise.all([auth.botLogin(), auth.botLogin(), auth.botLogin()]);
    expect(slugs).toEqual([`${SLUG}[bot]`, `${SLUG}[bot]`, `${SLUG}[bot]`]);
    expect(fake.requests.filter((q) => q.path === '/app')).toHaveLength(1);
  });

  it('a 401 on an API call re-mints and retries exactly once', async () => {
    const id = await pendingReport();
    const auth = useApp();
    await auth.getAuthHeader();
    fake.revokeTokens(); // the cached token is now rejected
    expect(await runJob(id)).toBe('created');
    expect(auth.mints).toBe(2);
    expect(fake.issues).toHaveLength(1);
  });

  it('a second 401 fails the report: no retry loop, credential fingerprint recorded', async () => {
    const id = await pendingReport();
    const auth = useApp();
    fake.failNext('POST issue', { status: 401 }, 2);
    expect(await runJob(id)).toBe('failed');
    expect(auth.mints).toBe(2); // first token + one re-mint, never a third
    expect(fake.requests.filter((q) => q.method === 'POST' && /\/issues$/.test(q.path))).toHaveLength(2);
    expect(await row(id)).toMatchObject({ status: 'failed', status_note: 'GitHub từ chối (401)', token_fp: appFp });
  });

  it('a rejected mint (404/401) fails without looping; a 5xx mint is retried by the queue', async () => {
    const id = await pendingReport();
    useApp();
    fake.failNext('POST mint', { status: 404 });
    expect(await runJob(id)).toBe('failed');
    expect(await row(id)).toMatchObject({ status: 'failed', token_fp: appFp });
    await ds.query("UPDATE support_reports SET status = 'pending', token_fp = NULL WHERE id = $1", [id]);
    fake.failNext('POST mint', { status: 503 });
    await expect(runJob(id, 0)).rejects.toThrow(/503/);
  });

  it('dedupe: a lost response is found by the bot author and not duplicated', async () => {
    const id = await pendingReport();
    useApp();
    fake.failNext('POST issue', { status: 500, afterCreate: true });
    await expect(runJob(id, 0)).rejects.toThrow();
    expect(fake.issues).toHaveLength(1);
    expect(await runJob(id, 1)).toBe('created');
    expect(fake.issues).toHaveLength(1);
    const search = fake.requests.find((q) => q.path === '/search/issues');
    expect(search).toBeDefined();
    expect((await row(id)).issue_number).toBe(fake.issues[0].number);
  });

  it('dedupe searches author:app/<slug> and never adopts an issue by another author', async () => {
    const id = await pendingReport();
    useApp();
    fake.failNext('POST issue', { status: 500, afterCreate: true });
    await expect(runJob(id, 0)).rejects.toThrow();
    fake.issues[0].login = 'someone-else'; // same marker, wrong author
    expect(await runJob(id, 1)).toBe('created');
    expect(fake.issues).toHaveLength(2);
    expect(fake.issues[1].login).toBe(`${SLUG}[bot]`);
  });

  it('redactionSecrets() is wired into rendering: secrets injected AFTER intake (patterns cannot catch them) never reach the issue', async () => {
    fake.tokenPrefix = 'opaque-inst-'; // not ghs_…: only the secret list can remove it
    const id = await pendingReport();
    const auth = useApp();
    const token = (await auth.getAuthHeader()).replace('Bearer ', '');
    expect(token).not.toMatch(/^ghs_/);
    const fragment = PEM.split('\n')[2]; // one full key line
    await ds.query('UPDATE support_reports SET description = $1 WHERE id = $2', [`${D} injected after intake: ${token} and ${fragment}`, id]);
    expect(await runJob(id)).toBe('created');
    const out = allRendered();
    expect(out).not.toContain(token);
    expect(out).not.toContain(fragment);
    expect(out).toContain('[REDACTED]');
    auth.invalidate();
    const secrets = auth.redactionSecrets();
    expect(secrets).toEqual(expect.arrayContaining([token, B64, PEM]));
    await auth.getAuthHeader();
    expect(auth.redactionSecrets().some((x) => x.split('.').length === 3 && x.startsWith('ey'))).toBe(true); // the last JWT
  });

  it('handleError redacts a GithubError message containing the installation token (error, status_note)', async () => {
    fake.tokenPrefix = 'opaque-inst-';
    const id = await pendingReport();
    const auth = useApp();
    const token = (await auth.getAuthHeader()).replace('Bearer ', '');
    const spy = jest.spyOn(gh, 'createIssue').mockRejectedValue(new GithubError(500, `boom ${token} and ${PEM.split('\n')[1]}`));
    try {
      const err = await runJob(id, 0).then(() => null, (e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err!.message).toContain('[REDACTED]');
      expect(err!.message).not.toContain(token);
      expect(err!.message).not.toContain(PEM.split('\n')[1]);
      spy.mockRejectedValue(new GithubError(401, `denied ${token}`));
      expect(await runJob(id, 0)).toBe('failed');
      const db = await row(id);
      expect(JSON.stringify(db)).not.toContain(token);
      expect(db.status_note).toBe('GitHub từ chối (401)');
    } finally { spy.mockRestore(); }
  });

  it('API process with App-only config (no PAT): the report is queued, not "waiting for GitHub"', async () => {
    useApp();
    expect(env.support.githubToken).toBeUndefined();
    const r = await request(app.getHttpServer()).post('/api/v1/support/reports').set(bearer(tokA)).send({ route: '/dashboard', includeDiagnostics: false, description: `${D} ${rnd()} app-only config` }).expect(202);
    expect(r.body).toMatchObject({ status: 'queued', statusNote: null });
    const end = Date.now() + 15000;
    while ((await row(r.body.id)).status !== 'created') { if (Date.now() > end) throw new Error('not created'); await new Promise((x) => setTimeout(x, 100)); }
    expect(fake.issues[0].login).toBe(`${SLUG}[bot]`);
  });

  it('invalidate(usedToken) clears the cache only when it still holds that token', async () => {
    const auth = useApp();
    const t1 = (await auth.getAuthHeader()).replace('Bearer ', '');
    auth.invalidate('some-older-token');
    expect((await auth.getAuthHeader()).replace('Bearer ', '')).toBe(t1);
    expect(auth.mints).toBe(1);
    auth.invalidate(t1);
    expect((await auth.getAuthHeader()).replace('Bearer ', '')).not.toBe(t1);
    expect(auth.mints).toBe(2);
  });

  it('the fingerprint changes with the key (rotation retries rejected rows) and exposes none of it', () => {
    const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const a = new AppAuth(appCfg(), 'https://x.test', 'dtsolar');
    const b = new AppAuth(appCfg({ privateKeyPem: other }), 'https://x.test', 'dtsolar');
    expect(a.credentialFingerprint()).not.toBe(b.credentialFingerprint());
    expect(a.credentialFingerprint()).toMatch(/^[0-9a-f]{8}$/);
  });

  it('the credential fingerprint is stable across mints; PAT fingerprint keeps the old formula', async () => {
    const auth = useApp();
    expect(auth.credentialFingerprint()).toBe(appFp);
    await auth.getAuthHeader();
    auth.invalidate();
    await auth.getAuthHeader();
    expect(auth.mints).toBe(2);
    expect(auth.credentialFingerprint()).toBe(appFp);
    usePat();
    expect(gh.auth.credentialFingerprint()).toBe(tokenFingerprint(PAT));
    expect(tokenFingerprint(PAT)).toBe(createHash('sha256').update(PAT).digest('hex').slice(0, 8));
  });

  it('switching PAT → App re-enqueues failed rows with a token_fp (credential changed) and leaves NULL token_fp rows alone', async () => {
    const [withFp, withoutFp] = [await pendingReport(), await pendingReport()];
    await ds.query("UPDATE support_reports SET status = 'failed', token_fp = $1 WHERE id = $2", [tokenFingerprint(PAT), withFp]);
    await ds.query("UPDATE support_reports SET status = 'failed', token_fp = NULL WHERE id = $1", [withoutFp]);
    useApp();
    expect((await issues.sweep()).enqueued).toBeGreaterThanOrEqual(1);
    await (async () => { const end = Date.now() + 15000; while ((await row(withFp)).status !== 'created') { if (Date.now() > end) throw new Error('not created'); await new Promise((r) => setTimeout(r, 100)); } })();
    expect(fake.issues.every((i) => i.login === `${SLUG}[bot]`)).toBe(true);
    expect(await row(withoutFp)).toMatchObject({ status: 'failed', token_fp: null });
    // and once on the App fingerprint a failed row is not swept again
    await ds.query("UPDATE support_reports SET status = 'failed', token_fp = $1 WHERE id = $2", [appFp, withFp]);
    await issues.sweep();
    expect((await row(withFp)).status).toBe('failed');
  });

  it('App config wins over a PAT; an ignored/absent App config falls back to the PAT', async () => {
    const a = await pendingReport();
    useApp();
    env.support.githubToken = PAT;
    expect(gh.auth.mode).toBe('app');
    env.support.githubApp = undefined;
    env.support.githubAppProblem = 'GitHub App config incomplete, missing GITHUB_APP_ID';
    fake.app = undefined;
    expect(gh.auth.mode).toBe('pat');
    expect(await runJob(a)).toBe('created');
    expect(fake.requests.every((q) => q.auth === `Bearer ${PAT}` && !q.path.startsWith('/app'))).toBe(true);
    expect(fake.requests.some((q) => q.path === '/user')).toBe(false); // no search without attempts; login only on dedupe
    env.support.githubAppProblem = undefined;
  });

  it('with neither App nor PAT the report stays pending', async () => {
    const id = await pendingReport();
    expect(await runJob(id)).toBe('no-token');
    expect(await row(id)).toMatchObject({ status: 'pending', status_note: 'Chờ cấu hình GitHub' });
    expect(fake.requests).toHaveLength(0);
  });
});
