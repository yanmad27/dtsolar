import 'reflect-metadata';
import { mkdtempSync, existsSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { DataSource, Repository } from 'typeorm';
import { loadEnv } from '../src/config/env';
import { File } from '../src/database/entities/file.entity';
import { runSeed } from '../src/database/seeds/seed';
import { FileStorageService, safeExtension } from '../src/modules/files/file-storage.service';
import { bearer, loginToken } from './helpers';

loadEnv();
const STORAGE = mkdtempSync(join(tmpdir(), 'dt-files-test-'));
process.env.STORAGE_ROOT = STORAGE;

let app: INestApplication;
let owner: string, other: string, viewer: string;

beforeAll(async () => {
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await runSeed(app.get(DataSource));
  owner = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
  viewer = await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn');
  other = await loginToken(app, 'DEMO2', 'admin@demo2.vn');
});
afterAll(async () => {
  await app.close();
  rmSync(STORAGE, { recursive: true, force: true });
});

const upload = (token: string, name = 'báo cáo.PDF', fields: Record<string, string> = {}) => {
  const r = request(app.getHttpServer()).post('/api/v1/files').set(bearer(token))
    .field('module', fields.module ?? 'documents').field('entityType', fields.entityType ?? 'project');
  if (fields.entityId) r.field('entityId', fields.entityId);
  return r.attach('file', Buffer.from('hello helio'), { filename: name, contentType: 'application/pdf' });
};

describe('files', () => {
  it('uploads outside the repo under organizations/{org}/{module}/yyyy/mm/uuid.ext and downloads it', async () => {
    const up = await upload(owner, 'báo cáo.PDF', { entityId: '12' }).expect(201);
    expect(up.body).toMatchObject({ module: 'documents', entityType: 'project', entityId: '12', originalName: 'báo cáo.PDF', fileSize: '11' });
    expect(up.body.relativePath).toBeUndefined(); // storage layout is not exposed
    const row = await app.get<Repository<File>>(getRepositoryToken(File)).findOneByOrFail({ id: up.body.id });
    expect(row.relativePath).toMatch(new RegExp(`^organizations/${row.organizationId}/documents/\\d{4}/\\d{2}/[0-9a-f-]{36}\\.pdf$`));
    const abs = join(STORAGE, row.relativePath);
    expect(existsSync(abs)).toBe(true);
    expect(readFileSync(abs, 'utf8')).toBe('hello helio');
    expect(abs.startsWith(process.cwd())).toBe(false);

    const dl = await request(app.getHttpServer()).get(`/api/v1/files/${up.body.id}/download`).set(bearer(owner)).expect(200);
    expect(dl.body.toString()).toBe('hello helio');
    expect(dl.headers['content-disposition']).toContain(`filename*=UTF-8''b%C3%A1o%20c%C3%A1o.PDF`);
    expect(dl.headers['content-disposition']).toMatch(/^attachment;/);
    expect(dl.headers['x-content-type-options']).toBe('nosniff');
  });

  it('requires auth and permissions; download of another tenant file is 404', async () => {
    const up = await upload(owner).expect(201);
    await request(app.getHttpServer()).get(`/api/v1/files/${up.body.id}/download`).expect(401);
    await upload(viewer).expect(403); // viewer has files:read only
    await request(app.getHttpServer()).get(`/api/v1/files/${up.body.id}/download`).set(bearer(viewer)).expect(200);
    const r = await request(app.getHttpServer()).get(`/api/v1/files/${up.body.id}/download`).set(bearer(other)).expect(404);
    expect(r.body).toMatchObject({ statusCode: 404, error: 'Not Found' });
    await request(app.getHttpServer()).get('/api/v1/files/abc/download').set(bearer(owner)).expect(404);
  });

  it('rejects bad module / missing file; sanitizes odd extensions', async () => {
    await upload(owner, 'a.txt', { module: '../../etc' }).expect(400);
    await upload(owner, 'a.txt', { entityType: '../x' }).expect(400);
    await request(app.getHttpServer()).post('/api/v1/files').set(bearer(owner)).field('module', 'documents').field('entityType', 'p').expect(400);
    expect(safeExtension('x.p/../h p')).toBe('');
    expect(safeExtension('evil.PhP')).toBe('.php');
    expect(safeExtension('noext')).toBe('');
    const up = await upload(owner, 'weird.<script>').expect(201);
    const row = await app.get<Repository<File>>(getRepositoryToken(File)).findOneByOrFail({ id: up.body.id });
    expect(row.storedName).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('path containment: traversal paths are refused, a tampered row downloads as 404', async () => {
    const st = app.get(FileStorageService);
    for (const p of ['../evil', 'a/../../evil', '/etc/passwd', '']) expect(() => st.resolveContained(p)).toThrow();
    expect(() => st.resolveContained('organizations/1/x.txt')).not.toThrow();
    const repo = app.get<Repository<File>>(getRepositoryToken(File));
    const up = await upload(owner).expect(201);
    await repo.update(up.body.id, { relativePath: '../../../../etc/passwd' });
    await request(app.getHttpServer()).get(`/api/v1/files/${up.body.id}/download`).set(bearer(owner)).expect(404);
  });

  it('returns a clean 404 when the stored file is missing on disk', async () => {
    const up = await upload(owner).expect(201);
    const row = await app.get<Repository<File>>(getRepositoryToken(File)).findOneByOrFail({ id: up.body.id });
    rmSync(join(STORAGE, row.relativePath));
    const r = await request(app.getHttpServer()).get(`/api/v1/files/${up.body.id}/download`).set(bearer(owner)).expect(404);
    expect(r.body).toMatchObject({ statusCode: 404, error: 'Not Found' });
  });

  it('deletes the written file when the DB insert fails', async () => {
    const repo = app.get<Repository<File>>(getRepositoryToken(File));
    const count = (d: string): number => (existsSync(d) ? readdirSync(d, { recursive: true }).length : 0);
    const before = count(STORAGE);
    const spy = jest.spyOn(repo, 'save').mockRejectedValueOnce(new Error('db down'));
    await upload(owner).expect(500);
    spy.mockRestore();
    expect(count(STORAGE)).toBe(before);
  });

  it('rejects files over 50 MB with 413', async () => {
    const big = Buffer.alloc(50 * 1024 * 1024 + 1);
    const r = await request(app.getHttpServer()).post('/api/v1/files').set(bearer(owner))
      .field('module', 'documents').field('entityType', 'p').attach('file', big, { filename: 'big.bin' });
    expect(r.status).toBe(413);
  });
});
