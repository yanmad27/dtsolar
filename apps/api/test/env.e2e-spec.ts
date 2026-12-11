import { readEnv } from '../src/config/env';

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
    ['SUPPORT_MODEL', 'bad model'], ['LLM_BASE_URL', 'http://insecure.test'], ['LLM_BASE_URL', 'https://u:p@llm.test'], ['LLM_BASE_URL', 'https://llm.test/?k=v'], ['LLM_BASE_URL', 'https://llm.test/#f'], ['LLM_BASE_URL', 'http://example.com'], ['GITHUB_ISSUES_REPO', 'nope'], ['GITHUB_API_URL', 'http://insecure.test'],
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
