import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { loadEnv } from '../src/config/env';
import { AnthropicClientFactory } from '../src/modules/support/ai/anthropic-client.factory';
import { bearer, loginToken } from './helpers';

loadEnv();
const KEYS = ['ANTHROPIC_API_KEY', 'SUPPORT_CHAT_PER_USER_HOUR', 'SUPPORT_CHAT_PER_ORG_HOUR', 'SUPPORT_CHAT_GLOBAL_HOUR'];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
const sdkCreate = jest.fn();
const fakeFactory = { model: 'claude-haiku-5-5', enabled: true, get: () => ({ messages: { create: sdkCreate } }) };

async function boot(env: Record<string, string | undefined>, mockSdk = false): Promise<INestApplication> {
  for (const k of KEYS) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  let b = Test.createTestingModule({ imports: [AppModule] });
  if (mockSdk) b = b.overrideProvider(AnthropicClientFactory).useValue(fakeFactory);
  const app = (await b.compile()).createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1');
  return app;
}
const chat = (app: INestApplication, token: string, content: string) =>
  request(app.getHttpServer()).post('/api/v1/support/chat').set(bearer(token)).send({ messages: [{ role: 'user', content }] });
const login = (app: INestApplication) => loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
afterAll(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });
beforeEach(() => { sdkCreate.mockReset(); sdkCreate.mockResolvedValue({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Trả lời AI' }] }); });

describe('POST /support/chat without ANTHROPIC_API_KEY', () => {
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
    const app = await boot({ ANTHROPIC_API_KEY: 'sk-test-not-real' }, true);
    try {
      const t = await login(app);
      for (let i = 0; i < 30; i++) await chat(app, t, 'xin chào').expect(200);
      expect(sdkCreate).toHaveBeenCalledTimes(30);
      const r = await chat(app, t, 'xin chào').expect(429);
      expect(r.body.message).toMatch(/quá nhiều/);
      expect(sdkCreate).toHaveBeenCalledTimes(30);
    } finally { await app.close(); }
  });
  it.each([['SUPPORT_CHAT_PER_ORG_HOUR'], ['SUPPORT_CHAT_GLOBAL_HOUR']])('%s → 429 without SDK call', async (key) => {
    const app = await boot({ ANTHROPIC_API_KEY: 'sk-test-not-real', [key]: '2' }, true);
    try {
      const t = await login(app);
      await chat(app, t, 'a').expect(200).expect((r) => expect(r.body.mode).toBe('ai'));
      await chat(app, t, 'b').expect(200);
      await chat(app, t, 'c').expect(429);
      expect(sdkCreate).toHaveBeenCalledTimes(2);
    } finally { await app.close(); }
  });
  it('SDK failure still returns 200 canned', async () => {
    sdkCreate.mockRejectedValue(new Error('down'));
    const app = await boot({ ANTHROPIC_API_KEY: 'sk-test-not-real' }, true);
    try {
      const r = await chat(app, await login(app), 'xin chào').expect(200);
      expect(r.body.mode).toBe('canned');
    } finally { await app.close(); }
  });
});
