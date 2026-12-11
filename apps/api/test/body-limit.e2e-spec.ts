import 'reflect-metadata';
import { Body, Controller, Post, Put, type INestApplication } from '@nestjs/common';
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
  @Put('support/reports') put(@Body() b: { pad?: string }) { return { len: b.pad?.length ?? 0 }; }
  @Post('support/reports/:id/x') sub(@Body() b: { pad?: string }) { return { len: b.pad?.length ?? 0 }; }
  @Post('other') other(@Body() b: { pad?: string }) { return { len: b.pad?.length ?? 0 }; }
}

// S0: only /support/reports gets the 512 kB JSON limit; every other route keeps Nest's default (100 kB) and still parses bodies.
describe('JSON body limits', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ controllers: [EchoController] }).compile();
    app = mod.createNestApplication({ bufferLogs: true });
    setupApp(app);
    await app.listen(0, '127.0.0.1');
  });
  afterAll(async () => { await app.close(); });

  const pad = (n: number) => ({ pad: 'a'.repeat(n) });
  it('accepts ~400 kB on /support/reports and rejects 600 kB', async () => {
    const url = await app.getUrl();
    await request(url).post('/api/v1/support/reports').send(pad(400_000)).expect(201).expect({ len: 400_000 });
    await request(url).post('/api/v1/support/reports').send(pad(600_000)).expect(413);
  });
  it('keeps the default limit on other methods and sub-paths of /support/reports', async () => {
    const url = await app.getUrl();
    await request(url).put('/api/v1/support/reports').send(pad(200_000)).expect(413);
    await request(url).post('/api/v1/support/reports/1/x').send(pad(200_000)).expect(413);
    await request(url).post('/api/v1/support/reports/1/x').send(pad(10)).expect(201);
  });
  it('keeps the default limit elsewhere and still parses normal bodies', async () => {
    const url = await app.getUrl();
    await request(url).post('/api/v1/other').send(pad(10)).expect(201).expect({ len: 10 });
    await request(url).post('/api/v1/other').send(pad(200_000)).expect(413);
  });
});
