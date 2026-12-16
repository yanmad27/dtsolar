import 'reflect-metadata';
import { mkdtempSync, existsSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, NotFoundException, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import request from 'supertest';
import { JwtService } from '@nestjs/jwt';
import { allPermissions } from '@dt/shared';
import { DataSource, Repository } from 'typeorm';
import { loadEnv } from '../src/config/env';
import { FileLinkRegistry, FileLinkService } from '../src/core/file-links';
import { Organization } from '../src/database/entities/organization.entity';
import { Customer } from '../src/database/entities/customer.entity';
import { File } from '../src/database/entities/file.entity';
import { runSeed } from '../src/database/seeds/seed';
import { FileStorageService, safeExtension } from '../src/modules/files/file-storage.service';
import { bearer, loginToken } from './helpers';

loadEnv();
const STORAGE = mkdtempSync(join(tmpdir(), 'dt-files-test-'));
process.env.STORAGE_ROOT = STORAGE;

let app: INestApplication;
let owner: string, other: string, viewer: string;
type Fx = { orgId: string; customerId: string; token: string };
let mine: Fx, foreign: Fx;

beforeAll(async () => {
  const { AppModule } = await import('../src/app.module');
  const { setupApp } = await import('../src/app.setup');
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication();
  setupApp(app);
  await app.init();
  await app.listen(0, '127.0.0.1'); // #112: loopback-only, see test/env.ts
  await runSeed(app.get(DataSource));
  owner = await loginToken(app, 'DTSOLAR', 'admin@dtsolar.vn');
  viewer = await loginToken(app, 'DTSOLAR', 'viewer@dtsolar.vn');
  other = await loginToken(app, 'DEMO2', 'admin@demo2.vn');
  // Link fixtures live in throwaway orgs, never in the seeded demo orgs.
  const ds = app.get(DataSource);
  const jwt = app.get(JwtService);
  const mk = async (tag: string) => {
    const code = `FL${tag}${Date.now().toString(36)}`.toUpperCase();
    const org = await ds.getRepository(Organization).save({ code, name: code });
    const c = await ds.getRepository(Customer).save({ organizationId: org.id, code: 'LT1', name: 'Link target' });
    const token = await jwt.signAsync({ sub: '1', org: org.id, orgCode: code, role: 'OWNER', perms: allPermissions() });
    return { orgId: org.id, customerId: c.id, token };
  };
  mine = await mk('M');
  foreign = await mk('F');
});
afterAll(async () => {
  const ds = app.get(DataSource);
  for (const o of [mine, foreign]) {
    if (!o) continue;
    await ds.query('DELETE FROM files WHERE organization_id = $1', [o.orgId]);
    await ds.query('DELETE FROM customers WHERE organization_id = $1', [o.orgId]);
    await ds.query('DELETE FROM organizations WHERE id = $1', [o.orgId]);
  }
  await app.close();
  rmSync(STORAGE, { recursive: true, force: true });
});

const upload = (token: string, name = 'báo cáo.PDF', fields: Record<string, string> = {}) => {
  const r = request(app.getHttpServer()).post('/api/v1/files').set(bearer(token))
    .field('module', fields.module ?? 'documents').field('entityType', fields.entityType ?? 'customer');
  if (fields.entityId) r.field('entityId', fields.entityId);
  return r.attach('file', Buffer.from('hello dtsolar'), { filename: name, contentType: 'application/pdf' });
};

const STAGING = join(STORAGE, '.tmp-uploads');
const staged = (): string[] => (existsSync(STAGING) ? readdirSync(STAGING) : []);

describe('files', () => {
  it('uploads outside the repo under organizations/{org}/{module}/yyyy/mm/uuid.ext and downloads it', async () => {
    const up = await upload(mine.token, 'báo cáo.PDF', { entityType: 'customer', entityId: mine.customerId }).expect(201);
    expect(up.body).toMatchObject({ module: 'documents', entityType: 'customer', entityId: mine.customerId, originalName: 'báo cáo.PDF', fileSize: '13' });
    expect(up.body.relativePath).toBeUndefined(); // storage layout is not exposed
    const row = await app.get<Repository<File>>(getRepositoryToken(File)).findOneByOrFail({ id: up.body.id });
    expect(row.relativePath).toMatch(new RegExp(`^organizations/${row.organizationId}/documents/\\d{4}/\\d{2}/[0-9a-f-]{36}\\.pdf$`));
    const abs = join(STORAGE, row.relativePath);
    expect(existsSync(abs)).toBe(true);
    expect(readFileSync(abs, 'utf8')).toBe('hello dtsolar');
    expect(abs.startsWith(process.cwd())).toBe(false);
    expect(staged()).toEqual([]); // moved out of the staging dir, not copied

    const dl = await request(app.getHttpServer()).get(`/api/v1/files/${up.body.id}/download`).set(bearer(mine.token)).expect(200);
    expect(dl.body.toString()).toBe('hello dtsolar');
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
    expect(staged()).toEqual([]); // the partial upload is not left behind
  });

  it('a validation failure after the bytes were received leaves no staged file', async () => {
    await upload(owner, 'a.txt', { module: '../../etc' }).expect(400);
    await upload(mine.token, 'a.pdf', { entityType: 'customer', entityId: foreign.customerId }).expect(404);
    await upload(owner, 'a.txt', { entityType: 'spaceship' }).expect(400);
    expect(staged()).toEqual([]);
  });

  it('streams a larger upload to disk with the exact bytes', async () => {
    const big = Buffer.alloc(6 * 1024 * 1024, 'abc');
    const up = await request(app.getHttpServer()).post('/api/v1/files').set(bearer(owner))
      .field('module', 'documents').field('entityType', 'customer').attach('file', big, { filename: 'big.bin' }).expect(201);
    expect(up.body.fileSize).toBe(String(big.length));
    const row = await app.get<Repository<File>>(getRepositoryToken(File)).findOneByOrFail({ id: up.body.id });
    expect(readFileSync(join(STORAGE, row.relativePath)).equals(big)).toBe(true);
    expect(staged()).toEqual([]);
  });
});

describe('DELETE /files/:id removes the blob', () => {
  const rowOf = (id: string) => app.get<Repository<File>>(getRepositoryToken(File)).findOneOrFail({ where: { id }, withDeleted: true });
  const del = (token: string, id: string) => request(app.getHttpServer()).delete(`/api/v1/files/${id}`).set(bearer(token));

  it('soft-deletes the row, unlinks the blob and the download is then 404', async () => {
    const up = await upload(mine.token, 'a.pdf', { entityType: 'customer', entityId: mine.customerId }).expect(201);
    const row = await rowOf(up.body.id);
    const abs = join(STORAGE, row.relativePath);
    expect(existsSync(abs)).toBe(true);
    await del(mine.token, up.body.id).expect(204);
    expect(existsSync(abs)).toBe(false);
    expect((await rowOf(up.body.id)).deletedAt).not.toBeNull();
    await request(app.getHttpServer()).get(`/api/v1/files/${up.body.id}/download`).set(bearer(mine.token)).expect(404);
    await del(mine.token, up.body.id).expect(404); // already gone
  });

  it("another org's delete is 404 and the blob stays", async () => {
    const up = await upload(mine.token, 'a.pdf', { entityType: 'customer', entityId: mine.customerId }).expect(201);
    const abs = join(STORAGE, (await rowOf(up.body.id)).relativePath);
    await del(foreign.token, up.body.id).expect(404);
    expect(existsSync(abs)).toBe(true);
    expect((await rowOf(up.body.id)).deletedAt).toBeNull();
    await request(app.getHttpServer()).get(`/api/v1/files/${up.body.id}/download`).set(bearer(mine.token)).expect(200);
  });

  it('needs files:write (viewer 403, anonymous 401) and leaves the blob', async () => {
    const up = await upload(owner).expect(201);
    const abs = join(STORAGE, (await rowOf(up.body.id)).relativePath);
    await del(viewer, up.body.id).expect(403);
    await request(app.getHttpServer()).delete(`/api/v1/files/${up.body.id}`).expect(401);
    expect(existsSync(abs)).toBe(true);
  });

  it('succeeds when the blob is already missing', async () => {
    const up = await upload(owner).expect(201);
    rmSync(join(STORAGE, (await rowOf(up.body.id)).relativePath));
    await del(owner, up.body.id).expect(204);
    expect((await rowOf(up.body.id)).deletedAt).not.toBeNull();
  });
});

describe('file attachment helper (entity ownership)', () => {
  it('links an upload to an entity of the caller org', async () => {
    const r = await upload(mine.token, 'a.pdf', { entityType: 'customer', entityId: mine.customerId }).expect(201);
    expect(r.body.entityId).toBe(mine.customerId);
  });

  it("foreign org's entity → 404 and nothing is written to disk or DB", async () => {
    const repo = app.get<Repository<File>>(getRepositoryToken(File));
    const before = await repo.count();
    const r = await upload(mine.token, 'a.pdf', { entityType: 'customer', entityId: foreign.customerId }).expect(404);
    expect(r.body).toMatchObject({ statusCode: 404, error: 'Not Found' });
    expect(await repo.count()).toBe(before);
    await upload(foreign.token, 'a.pdf', { entityType: 'customer', entityId: mine.customerId }).expect(404);
  });

  it('unknown entityType with an entityId → 400; missing entity id → 404; no entityId: only registered types', async () => {
    await upload(mine.token, 'a.pdf', { entityType: 'spaceship', entityId: mine.customerId }).expect(400);
    await upload(mine.token, 'a.pdf', { entityType: 'customer', entityId: '999999999' }).expect(404);
    await upload(mine.token, 'a.pdf', { entityType: 'spaceship' }).expect(400); // unregistered type is rejected even without entityId
    await upload(mine.token, 'a.pdf', { entityType: 'customer' }).expect(201); // registered type, not linked yet
  });

  it('FileLinkService.link verifies both the file and the entity; registry rejects conflicting registrations', async () => {
    const links = app.get(FileLinkService);
    const ds = app.get(DataSource);
    const up = await upload(mine.token, 'a.pdf', { entityType: 'customer' }).expect(201);
    const ownerUser = { userId: '1', organizationId: mine.orgId } as never;
    const otherUser = { userId: '1', organizationId: foreign.orgId } as never;
    await expect(links.link(ownerUser, up.body.id, 'customer', foreign.customerId)).rejects.toBeInstanceOf(NotFoundException);
    await expect(links.link(otherUser, up.body.id, 'customer', foreign.customerId)).rejects.toBeInstanceOf(NotFoundException); // foreign file
    await expect(links.link(ownerUser, up.body.id, 'nope', mine.customerId)).rejects.toBeInstanceOf(BadRequestException);
    const linked = await links.link(ownerUser, up.body.id, 'customer', mine.customerId);
    expect(linked.entityId).toBe(mine.customerId);
    expect((await ds.getRepository(File).findOneByOrFail({ id: up.body.id })).entityId).toBe(mine.customerId);
    const reg = app.get(FileLinkRegistry);
    expect(reg.types()).toContain('customer');
    expect(() => reg.register('customer', File as never)).toThrow(/already registered/);
    expect(() => reg.register('Bad Type', Customer)).toThrow(/invalid entityType/);
  });
  describe('list / delete by entity', () => {
    const list = (token: string | null, qs: string) => {
      const r = request(app.getHttpServer()).get(`/api/v1/files?${qs}`);
      return token ? r.set(bearer(token)) : r;
    };
    const noPerms = () => app.get(JwtService).signAsync({ sub: '1', org: mine.orgId, orgCode: 'X', role: 'NONE', perms: [] });

    it('lists own entity files (newest first); another org entity → 404; unknown type → 400; no token → 401; no permission → 403', async () => {
      const a = await upload(mine.token, 'a.pdf', { entityType: 'customer', entityId: mine.customerId }).expect(201);
      const b = await upload(mine.token, 'b.pdf', { entityType: 'customer', entityId: mine.customerId }).expect(201);
      const ok = await list(mine.token, `entityType=customer&entityId=${mine.customerId}`).expect(200);
      expect(ok.body.total).toBe(ok.body.items.length);
      expect(ok.body.items.slice(0, 2).map((f: { id: string }) => f.id)).toEqual([b.body.id, a.body.id]);
      expect(ok.body.items[0]).toMatchObject({ originalName: 'b.pdf', entityType: 'customer', entityId: mine.customerId });
      expect(ok.body.items[0].relativePath).toBeUndefined();
      expect((await list(mine.token, 'entityType=customer&entityId=999999999').expect(404)).body.statusCode).toBe(404);
      await list(mine.token, `entityType=customer&entityId=${foreign.customerId}`).expect(404);
      await list(foreign.token, `entityType=customer&entityId=${mine.customerId}`).expect(404);
      await list(mine.token, `entityType=spaceship&entityId=${mine.customerId}`).expect(400);
      await list(mine.token, 'entityType=customer').expect(400);
      await list(null, `entityType=customer&entityId=${mine.customerId}`).expect(401);
      await list(await noPerms(), `entityType=customer&entityId=${mine.customerId}`).expect(403);
    });

    it('delete: own file → 204 and gone from list/download; foreign → 404; viewer / no token → 403/401', async () => {
      const up = await upload(mine.token, 'd.pdf', { entityType: 'customer', entityId: mine.customerId }).expect(201);
      const url = `/api/v1/files/${up.body.id}`;
      await request(app.getHttpServer()).delete(url).expect(401);
      await request(app.getHttpServer()).delete(url).set(bearer(viewer)).expect(403);
      await request(app.getHttpServer()).delete(url).set(bearer(foreign.token)).expect(404);
      await request(app.getHttpServer()).delete('/api/v1/files/abc').set(bearer(mine.token)).expect(404);
      await request(app.getHttpServer()).delete(url).set(bearer(mine.token)).expect(204);
      await request(app.getHttpServer()).delete(url).set(bearer(mine.token)).expect(404);
      await request(app.getHttpServer()).get(`${url}/download`).set(bearer(mine.token)).expect(404);
      const ids = (await list(mine.token, `entityType=customer&entityId=${mine.customerId}`).expect(200)).body.items.map((f: { id: string }) => f.id);
      expect(ids).not.toContain(up.body.id);
    });

    it('delete rules: unlinked files only by the uploader; orphaned linked files stay deletable', async () => {
      const jwt = app.get(JwtService);
      const user2 = await jwt.signAsync({ sub: '2', org: mine.orgId, orgCode: 'X', role: 'OWNER', perms: allPermissions() });
      const unlinked = await upload(mine.token, 'u.pdf', { entityType: 'customer' }).expect(201);
      await request(app.getHttpServer()).delete(`/api/v1/files/${unlinked.body.id}`).set(bearer(user2)).expect(404);
      await request(app.getHttpServer()).delete(`/api/v1/files/${unlinked.body.id}`).set(bearer(mine.token)).expect(204);
      const ds = app.get(DataSource);
      const c = await ds.getRepository(Customer).save({ organizationId: mine.orgId, code: 'ORPH', name: 'Orphan' });
      const linked = await upload(mine.token, 'o.pdf', { entityType: 'customer', entityId: c.id }).expect(201);
      await ds.getRepository(Customer).softDelete({ id: c.id });
      await request(app.getHttpServer()).delete(`/api/v1/files/${linked.body.id}`).set(bearer(user2)).expect(204);
    });

    it('per-entity canAccess hook gates upload link, list, download and delete (404)', async () => {
      let allow = true;
      app.get(FileLinkRegistry).register('guarded', Customer, { canAccess: () => allow });
      const up = await upload(mine.token, 'g.pdf', { entityType: 'guarded', entityId: mine.customerId }).expect(201);
      const q = `entityType=guarded&entityId=${mine.customerId}`;
      await list(mine.token, q).expect(200);
      allow = false;
      await list(mine.token, q).expect(404);
      await upload(mine.token, 'g2.pdf', { entityType: 'guarded', entityId: mine.customerId }).expect(404);
      await request(app.getHttpServer()).get(`/api/v1/files/${up.body.id}/download`).set(bearer(mine.token)).expect(404);
      await request(app.getHttpServer()).delete(`/api/v1/files/${up.body.id}`).set(bearer(mine.token)).expect(404);
      allow = true;
      await request(app.getHttpServer()).get(`/api/v1/files/${up.body.id}/download`).set(bearer(mine.token)).expect(200);
    });
  });
});
