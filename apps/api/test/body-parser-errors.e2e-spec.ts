import 'reflect-metadata';
import { Body, Controller, Get, Post, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Public } from '../src/common/decorators';
import { loadEnv } from '../src/config/env';
import { setupApp } from '../src/app.setup';

loadEnv();

@Public()
@Controller()
class EchoController {
  @Post('support/reports') reports(@Body() b: { pad?: string }) { return { len: b.pad?.length ?? 0 }; }
  @Post('other') other(@Body() b: { pad?: string }) { return { len: b.pad?.length ?? 0 }; }
  @Get('boom') boom() { throw Object.assign(new Error('secret internals'), { status: 400 }); }
  @Get('boom2') boom2() { throw new Error('plain'); }
}

describe('body-parser errors', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ controllers: [EchoController] }).compile();
    app = mod.createNestApplication({ bufferLogs: true });
    setupApp(app);
    await app.listen(0, '127.0.0.1');
  });
  afterAll(async () => { await app.close(); });

  const pad = (n: number) => ({ pad: 'a'.repeat(n) });
  it('oversize JSON on a normal route → 413 standard body', async () => {
    const r = await request(await app.getUrl()).post('/api/v1/other').send(pad(200_000)).expect(413);
    expect(r.body).toMatchObject({ statusCode: 413, error: 'Payload Too Large', message: 'Dữ liệu gửi lên quá lớn' });
    expect(typeof r.body.traceId).toBe('string');
  });
  it('>512 kB on POST /support/reports → 413 with traceId', async () => {
    const r = await request(await app.getUrl()).post('/api/v1/support/reports').send(pad(600_000)).expect(413);
    expect(r.body).toMatchObject({ statusCode: 413, message: 'Dữ liệu gửi lên quá lớn' });
    expect(typeof r.body.traceId).toBe('string');
  });
  it('malformed JSON → 400 without echoing the body', async () => {
    for (const path of ['/api/v1/other', '/api/v1/support/reports']) {
      const r = await request(await app.getUrl()).post(path).set('Content-Type', 'application/json').send('{"pad": "SECRETVALUE"').expect(400);
      expect(r.body).toMatchObject({ statusCode: 400, error: 'Bad Request', message: 'Dữ liệu gửi lên không hợp lệ' });
      expect(typeof r.body.traceId).toBe('string');
      expect(JSON.stringify(r.body)).not.toContain('SECRETVALUE');
    }
  });
  it('arbitrary thrown errors stay 500, even with status 400 and no expose/type', async () => {
    for (const p of ['boom', 'boom2']) {
      const r = await request(await app.getUrl()).get(`/api/v1/${p}`).expect(500);
      expect(r.body).toMatchObject({ statusCode: 500, error: 'Internal Server Error' });
      expect(JSON.stringify(r.body)).not.toContain('secret');
    }
  });
});
