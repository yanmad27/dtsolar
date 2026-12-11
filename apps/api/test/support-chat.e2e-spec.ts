import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { ChatRateLimiter } from '../src/modules/support/chat/chat-rate-limiter';
import { LlmClient } from '../src/modules/support/ai/llm-client';
import Redis from 'ioredis';
import { redisOptions } from '../src/config/redis';
import { readEnv } from '../src/config/env';
import { bearer, loginToken, purgeOwnQueueKeys } from './helpers';

loadEnv();
const KEYS = ['LLM_BASE_URL', 'LLM_API_KEY', 'SUPPORT_CHAT_PER_USER_HOUR', 'SUPPORT_CHAT_PER_ORG_HOUR', 'SUPPORT_CHAT_GLOBAL_HOUR'];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
// Each boot gets its own QUEUE_PREFIX so limiter counters (Redis) never leak between tests; purged at the end.
const BASE_PREFIX = process.env.QUEUE_PREFIX!;
const prefixes: string[] = [];
const sdkCreate = jest.fn();
const fakeLlm = { model: 'gpt-6-luna', enabled: true, complete: sdkCreate };

async function boot(env: Record<string, string | undefined>, mockSdk = false): Promise<INestApplication> {
  for (const k of KEYS) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  const prefix = `${BASE_PREFIX}-c${prefixes.length}`;
  prefixes.push(prefix);
  process.env.QUEUE_PREFIX = prefix;
  let b = Test.createTestingModule({ imports: [AppModule] });
  if (mockSdk) b = b.overrideProvider(LlmClient).useValue(fakeLlm);
  const app = (await b.compile()).createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1');
  return app;
}
const chat = (app: INestApplication, token: string, content: string) =>
  request(app.getHttpServer()).post('/api/v1/support/chat').set(bearer(token)).send({ messages: [{ role: 'user', content }] });
const login = (app: INestApplication) => loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
afterAll(async () => {
  const raw = new Redis(redisOptions(readEnv().redis));
  try { for (const p of prefixes) await purgeOwnQueueKeys(raw, p); } finally { raw.disconnect(); }
  process.env.QUEUE_PREFIX = BASE_PREFIX;
  for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});
beforeEach(() => { sdkCreate.mockReset(); sdkCreate.mockResolvedValue({ finishReason: 'stop', text: 'Trả lời AI' }); });

describe('POST /support/chat without LLM env', () => {
  let app: INestApplication; let token: string;
  beforeAll(async () => { app = await boot({}); token = await login(app); });
  afterAll(() => app.close());

  it('requires auth', async () => {
    await request(app.getHttpServer()).post('/api/v1/support/chat').send({ messages: [{ role: 'user', content: 'hi' }] }).expect(401);
  });
  it('answers in canned mode (Vietnamese)', async () => {
    const r = await chat(app, token, 'Làm sao thêm khách hàng?').expect(200);
    expect(r.body).toMatchObject({ mode: 'canned', suggestReport: false });
    expect(r.body.reply).toMatch(/Khách hàng/);
  });
  it('suggests a report for a malfunction', async () => {
    const r = await chat(app, token, 'Trang giám sát bị lỗi, không hiện biểu đồ').expect(200);
    expect(r.body).toMatchObject({ mode: 'canned', suggestReport: true });
  });
  it('validates the body (0 or 11 messages, 2001 chars)', async () => {
    const post = (messages: unknown) => request(app.getHttpServer()).post('/api/v1/support/chat').set(bearer(token)).send({ messages });
    await post([]).expect(400);
    await post(Array(11).fill({ role: 'user', content: 'x' })).expect(400);
    await post([{ role: 'user', content: 'x'.repeat(2001) }]).expect(400);
  });
});

describe('POST /support/chat caps (mocked SDK, key set)', () => {
  it('31st message in an hour for a user → 429 with no SDK call', async () => {
    const app = await boot({ LLM_BASE_URL: 'https://llm.test', LLM_API_KEY: 'sk-test-not-real' }, true);
    try {
      const t = await login(app);
      for (let i = 0; i < 30; i++) await chat(app, t, 'xin chào').expect(200);
      expect(sdkCreate).toHaveBeenCalledTimes(30);
      const r = await chat(app, t, 'xin chào').expect(429);
      expect(r.body.message).toMatch(/quá nhiều/);
      expect(sdkCreate).toHaveBeenCalledTimes(30);
    } finally { await app.close(); }
  });
  it('org cap → 429 without SDK call', async () => {
    const app = await boot({ LLM_BASE_URL: 'https://llm.test', LLM_API_KEY: 'sk-test-not-real', SUPPORT_CHAT_PER_ORG_HOUR: '2' }, true);
    try {
      const t = await login(app);
      await chat(app, t, 'a').expect(200).expect((r) => expect(r.body.mode).toBe('ai'));
      await chat(app, t, 'b').expect(200);
      await chat(app, t, 'c').expect(429);
      expect(sdkCreate).toHaveBeenCalledTimes(2);
    } finally { await app.close(); }
  });
  it('global cap → 200 canned (not 429) without SDK call', async () => {
    const app = await boot({ LLM_BASE_URL: 'https://llm.test', LLM_API_KEY: 'sk-test-not-real', SUPPORT_CHAT_GLOBAL_HOUR: '2' }, true);
    try {
      const t = await login(app);
      await chat(app, t, 'a').expect(200);
      await chat(app, t, 'b').expect(200);
      const r = await chat(app, t, 'c').expect(200);
      expect(r.body.mode).toBe('canned');
      expect(sdkCreate).toHaveBeenCalledTimes(2);
    } finally { await app.close(); }
  });
  it('3rd concurrent chat of a user → 429', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    sdkCreate.mockImplementation(async () => { await gate; return { finishReason: 'stop', text: 'ok' }; });
    const app = await boot({ LLM_BASE_URL: 'https://llm.test', LLM_API_KEY: 'sk-test-not-real' }, true);
    try {
      const t = await login(app);
      const a = chat(app, t, 'a').then((r) => r.status);
      const b = chat(app, t, 'b').then((r) => r.status);
      await new Promise((r) => setTimeout(r, 400));
      await chat(app, t, 'c').expect(429);
      release();
      expect(await Promise.all([a, b])).toEqual([200, 200]);
      await chat(app, t, 'd').expect(200);
    } finally { release(); await app.close(); }
  });
  it('limiter reconnects after the Redis connection drops', async () => {
    const app = await boot({ LLM_BASE_URL: 'https://llm.test', LLM_API_KEY: 'sk-test-not-real' }, true);
    try {
      const lim = app.get(ChatRateLimiter);
      expect(await lim.consume('9', 'reconnect')).toBe('ok');
      const client = await (lim as unknown as { client: () => Promise<{ disconnect: () => void; once: (e: string, f: () => void) => void }> }).client();
      await new Promise<void>((res) => { client.once('end', res); client.disconnect(); });
      expect(await lim.consume('9', 'reconnect')).toBe('ok'); // not 'canned' forever
    } finally { await app.close(); }
  });
  it('SDK failure still returns 200 canned', async () => {
    sdkCreate.mockRejectedValue(new Error('down'));
    const app = await boot({ LLM_BASE_URL: 'https://llm.test', LLM_API_KEY: 'sk-test-not-real' }, true);
    try {
      const r = await chat(app, await login(app), 'xin chào').expect(200);
      expect(r.body.mode).toBe('canned');
    } finally { await app.close(); }
  });
});
