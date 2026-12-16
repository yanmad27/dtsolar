import { generateKeyPairSync } from 'node:crypto';
import { inspect } from 'node:util';
import { Logger } from '@nestjs/common';
import { githubConfigured, parseGithubAppEnv, readEnv } from '../src/config/env';
import { GithubAuthProvider } from '../src/modules/support/reports/github-auth.provider';

const base = { JWT_SECRET: 'x'.repeat(40), DB_NAME: 'a', DB_USER: 'b', DB_PASSWORD: 'c' };
describe('readEnv', () => {
  it.each(['abc', '0', '-1', '1.5', 'NaN'])('rejects AUTH_THROTTLE_LIMIT=%s', (v) => {
    expect(() => readEnv({ ...base, AUTH_THROTTLE_LIMIT: v })).toThrow(/AUTH_THROTTLE_LIMIT/);
  });
  it('accepts a positive integer and defaults to 10', () => {
    expect(readEnv({ ...base, AUTH_THROTTLE_LIMIT: '25' }).throttleLimit).toBe(25);
    expect(readEnv(base).throttleLimit).toBe(10);
  });
});

describe('readEnv: support, logs and tracing vars', () => {
  const base2 = { JWT_SECRET: 'x'.repeat(40), DB_NAME: 'a', DB_USER: 'b', DB_PASSWORD: 'c' };
  it('applies defaults with no new env', () => {
    const e = readEnv(base2);
    expect(e.support).toEqual({
      llmBaseUrl: undefined, llmApiKey: undefined, model: 'gpt-6-luna',
      chatPerUserHour: 30, chatPerOrgHour: 100, chatGlobalHour: 300,
      reportsPerUserDay: 10, reportsPerOrgDay: 20, githubIssuesGlobalDay: 50, demoReportsPerOrgDay: 5,
      traceWindowMin: 30, githubToken: undefined, githubRepo: 'yanmad27/dtsolar', githubApiUrl: 'https://api.github.com',
      reportLabels: ['bug', 'from-app'], reportRetentionDays: 180,
    });
    expect([e.logPersist, e.logRetentionDays, e.appVersion]).toEqual([true, 14, 'unknown']);
  });
  it('treats empty strings as unset (compose passes ${VAR:-})', () => {
    const empty = Object.fromEntries(['LLM_BASE_URL', 'LLM_API_KEY', 'SUPPORT_MODEL', 'SUPPORT_CHAT_PER_USER_HOUR', 'SUPPORT_REPORTS_PER_ORG_DAY', 'SUPPORT_GITHUB_ISSUES_GLOBAL_DAY', 'SUPPORT_DEMO_REPORTS_PER_ORG_DAY', 'SUPPORT_REPORT_LABELS', 'GITHUB_ISSUES_TOKEN', 'GITHUB_ISSUES_REPO', 'GITHUB_API_URL', 'LOG_PERSIST', 'LOG_RETENTION_DAYS', 'APP_VERSION', 'SUPPORT_REPORT_RETENTION_DAYS'].map((k) => [k, '']));
    expect(readEnv({ ...base2, ...empty })).toEqual(readEnv(base2));
  });
  it('reads overrides, trims secrets and allows 0 demo reports', () => {
    const e = readEnv({ ...base2, LLM_API_KEY: ' k ', LLM_BASE_URL: ' https://llm.test/ ', GITHUB_ISSUES_TOKEN: ' t ', SUPPORT_DEMO_REPORTS_PER_ORG_DAY: '0', SUPPORT_REPORT_LABELS: 'a, b c', LOG_PERSIST: 'false', GITHUB_API_URL: 'https://gh.test' });
    expect([e.support.llmApiKey, e.support.llmBaseUrl, e.support.githubToken, e.support.demoReportsPerOrgDay, e.support.reportLabels, e.logPersist, e.support.githubApiUrl]).toEqual(['k', 'https://llm.test/', 't', 0, ['a', 'b c'], false, 'https://gh.test']);
  });
  it.each([
    ['SUPPORT_CHAT_PER_USER_HOUR', '0'], ['SUPPORT_CHAT_GLOBAL_HOUR', '100001'], ['SUPPORT_REPORTS_PER_USER_DAY', 'abc'],
    ['SUPPORT_TRACE_WINDOW_MIN', '241'], ['SUPPORT_REPORT_RETENTION_DAYS', '6'], ['LOG_RETENTION_DAYS', '366'],
    ['SUPPORT_MODEL', 'bad model'], ['LLM_BASE_URL', 'http://insecure.test'], ['LLM_BASE_URL', 'https://u:p@llm.test'], ['LLM_BASE_URL', 'https://llm.test/?k=v'], ['LLM_BASE_URL', 'https://llm.test/#f'], ['LLM_BASE_URL', 'http://example.com'], ['GITHUB_ISSUES_REPO', 'nope'], ['GITHUB_ISSUES_REPO', '../dtsolar'], ['GITHUB_ISSUES_REPO', 'owner/..'], ['GITHUB_ISSUES_REPO', './r'], ['GITHUB_ISSUES_REPO', 'o/.'], ['GITHUB_API_URL', 'http://insecure.test'],
    ['SUPPORT_REPORT_LABELS', 'ok,bad<label>'], ['LOG_PERSIST', 'maybe'], ['APP_VERSION', 'has space'],
  ])('rejects %s=%s', (k, v) => {
    expect(() => readEnv({ ...base2, [k]: v })).toThrow(new RegExp(k));
  });
  it('http loopback only outside production', () => {
    expect(readEnv({ ...base2, LLM_BASE_URL: 'http://127.0.0.1:9' }).support.llmBaseUrl).toBe('http://127.0.0.1:9');
    expect(() => readEnv({ ...base2, NODE_ENV: 'production', LLM_BASE_URL: 'http://127.0.0.1:9' })).toThrow(/LLM_BASE_URL/);
  });
  it('never echoes the secrets in an error', () => {
    expect(() => readEnv({ ...base2, LLM_API_KEY: 'sk-secret-key', LLM_BASE_URL: 'ftp://x', GITHUB_ISSUES_TOKEN: 'ghp_secret', SUPPORT_MODEL: 'bad model' })).toThrow(/^(?!.*(sk-secret-key|ghp_secret))/s);
  });
});

describe('readEnv: GitHub App config', () => {
  const b = { JWT_SECRET: 'x'.repeat(40), DB_NAME: 'a', DB_USER: 'b', DB_PASSWORD: 'c' };
  const pem = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const B64 = Buffer.from(pem).toString('base64');
  const full = { GITHUB_APP_ID: '123', GITHUB_APP_CLIENT_ID: 'Iv1.abc', GITHUB_APP_INSTALLATION_ID: '456', GITHUB_APP_PRIVATE_KEY_BASE64: B64 };
  const KEYS = Object.keys(full);

  it('unset and empty (compose passes "") = no App, no problem', () => {
    expect(readEnv(b).support).toMatchObject({ githubApp: undefined, githubAppProblem: undefined });
    const e = readEnv({ ...b, ...Object.fromEntries(KEYS.map((k) => [k, ''])) });
    expect(e.support.githubApp).toBeUndefined();
    expect(e.support.githubAppProblem).toBeUndefined();
  });
  it('all four valid → app config (trimmed), alongside a PAT', () => {
    const e = readEnv({ ...b, ...full, GITHUB_APP_ID: ' 123 ', GITHUB_ISSUES_TOKEN: 'pat' });
    expect(e.support.githubApp).toMatchObject({ appId: '123', clientId: 'Iv1.abc', installationId: '456' });
    expect(e.support.githubApp?.privateKeyPem).toBe(pem);
    expect(e.support.githubApp?.privateKeyBase64).toBe(B64);
    expect(e.support.githubAppProblem).toBeUndefined();
    expect(e.support.githubToken).toBe('pat');
    expect(githubConfigured(e.support)).toBe(true);
  });
  it.each(KEYS)('partial config (missing %s) does not throw: warning text names variables only, PAT stays usable', (missing) => {
    const e = readEnv({ ...b, ...full, [missing]: '', GITHUB_ISSUES_TOKEN: 'pat' });
    expect(e.support.githubApp).toBeUndefined();
    expect(e.support.githubAppProblem).toContain(missing);
    expect(e.support.githubAppProblem).not.toContain(B64);
    expect(githubConfigured(e.support)).toBe(true);
  });
  it('partial config without a PAT = unconfigured', () => {
    expect(githubConfigured(readEnv({ ...b, GITHUB_APP_ID: '1' }).support)).toBe(false);
  });
  it.each([
    ['GITHUB_APP_ID', 'abc'], ['GITHUB_APP_INSTALLATION_ID', '12x'], ['GITHUB_APP_CLIENT_ID', 'bad id!'],
    ['GITHUB_APP_PRIVATE_KEY_BASE64', 'bm90IGEga2V5'], ['GITHUB_APP_PRIVATE_KEY_BASE64', '!!!not-base64!!!'],
  ])('invalid %s does not throw and is reported by name', (k, v) => {
    const e = readEnv({ ...b, ...full, [k]: v, GITHUB_ISSUES_TOKEN: 'pat' });
    expect(e.support.githubApp).toBeUndefined();
    expect(e.support.githubAppProblem).toContain(k);
    expect(e.support.githubToken).toBe('pat');
  });
  it('never serializes the key: JSON/spread/inspect of the env carry no key material', () => {
    const e = readEnv({ ...b, ...full });
    const out = JSON.stringify(e.support) + JSON.stringify({ ...e.support.githubApp }) + inspect(e.support, { depth: 5 });
    expect(out).not.toContain(B64);
    expect(out).not.toContain(pem.split('\n')[1]);
    expect(out).toContain('Iv1.abc'); // non-secret fields still show
  });
  it('accepts owner/repo with dots inside segments but not . or .. segments', () => {
    expect(readEnv({ ...b, GITHUB_ISSUES_REPO: 'my.org/repo.js' }).support.githubRepo).toBe('my.org/repo.js');
    expect(readEnv(b).support.githubRepo).toBe('yanmad27/dtsolar');
  });
  it('rejects a non-RSA key', () => {
    const ec = Buffer.from(generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64');
    expect(parseGithubAppEnv({ ...full, GITHUB_APP_PRIVATE_KEY_BASE64: ec }).problem).toContain('GITHUB_APP_PRIVATE_KEY_BASE64');
  });
  it('never puts a value in the problem text, the log or the startup warning', () => {
    const SECRET = 'fake-key-material-XYZ123';
    const secretB64 = Buffer.from(SECRET).toString('base64');
    const e = readEnv({ ...b, ...full, GITHUB_APP_ID: 'not-numeric-77', GITHUB_APP_PRIVATE_KEY_BASE64: secretB64, GITHUB_ISSUES_TOKEN: 'ghp_pat_value' });
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    try {
      new GithubAuthProvider(e).onModuleInit();
      const out = JSON.stringify([e.support.githubAppProblem, warn.mock.calls, log.mock.calls]);
      for (const v of [SECRET, secretB64, 'not-numeric-77', 'ghp_pat_value', 'Iv1.abc']) expect(out).not.toContain(v);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain('GITHUB_APP_ID');
      expect(log.mock.calls.map((c) => String(c[0]))).toEqual(['GitHub auth mode: pat']);
    } finally { warn.mockRestore(); log.mockRestore(); }
  });
  it('logs the active mode once: app | pat | none', () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    try {
      new GithubAuthProvider(readEnv({ ...b, ...full })).onModuleInit();
      new GithubAuthProvider(readEnv({ ...b, GITHUB_ISSUES_TOKEN: 't' })).onModuleInit();
      new GithubAuthProvider(readEnv(b)).onModuleInit();
      expect(log.mock.calls.map((c) => String(c[0]))).toEqual(['GitHub auth mode: app', 'GitHub auth mode: pat', 'GitHub auth mode: none']);
    } finally { log.mockRestore(); }
  });
});
