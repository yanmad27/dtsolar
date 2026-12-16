import 'reflect-metadata';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { loadEnv } from '../src/config/env';
import { File } from '../src/database/entities/file.entity';
import { Organization } from '../src/database/entities/organization.entity';
import { FileStorageService } from '../src/modules/files/file-storage.service';
import { OrphanSweepProcessor } from '../src/modules/files/worker/orphan-sweep.processor';
import { FilesWorkerModule } from '../src/modules/files/worker/files-worker.module';
import { WorkerModule } from '../src/worker.module';
import { AppConfig } from '../src/config/config.module';
import { readEnv } from '../src/config/env';
import { readSweepConfig, sweepOrphanFiles, type SweepConfig } from '../src/modules/files/worker/orphan-sweep';

loadEnv();
const STORAGE = mkdtempSync(join(tmpdir(), 'dt-sweep-test-'));
const OUTSIDE = mkdtempSync(join(tmpdir(), 'dt-sweep-outside-'));
process.env.STORAGE_ROOT = STORAGE;

const H = 3_600_000;
const cfg = (over: Partial<SweepConfig> = {}): SweepConfig => ({ dryRun: true, graceHours: 24, maxSample: 100, maxDelete: 1000, ...over });
let ds: DataSource;
let storage: FileStorageService;
let orgId: string;
let n = 0;
let close: () => Promise<void>;
let app0: { get<T>(t: unknown): T };

const blob = (rel: string, ageH: number) => {
  const abs = storage.resolveContained(rel);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, 'x');
  const t = new Date(Date.now() - ageH * H);
  utimesSync(abs, t, t);
  return abs;
};
const rel = (name: string) => `organizations/${orgId}/documents/2026/01/${name}-${++n}.pdf`;
const row = async (relativePath: string, ageH: number, deleted = false) => {
  const f = await ds.getRepository(File).save({
    organizationId: orgId, module: 'documents', entityType: 'customer', entityId: null, originalName: 'SECRET-NAME.pdf',
    storedName: 's.pdf', mimeType: 'application/pdf', fileSize: '1', relativePath, uploadedBy: '1',
  });
  await ds.query('UPDATE files SET created_at = ?, deleted_at = ? WHERE id = ?', [new Date(Date.now() - ageH * H), deleted ? new Date() : null, f.id]);
  return f.id;
};
const run = (over: Partial<SweepConfig> = {}) => sweepOrphanFiles(ds, storage, cfg(over), Date.now(), orgId);
const rowExists = async (id: string) => ((await ds.query('SELECT id FROM files WHERE id = ?', [id])) as unknown[]).length === 1;

beforeAll(async () => {
  const { AppModule } = await import('../src/app.module');
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  ds = mod.get(DataSource);
  storage = mod.get(FileStorageService);
  close = () => mod.close();
  app0 = mod;
  const code = `SW${Date.now().toString(36)}`.toUpperCase();
  orgId = (await ds.getRepository(Organization).save({ code, name: code })).id;
});
afterAll(async () => {
  await ds.query('DELETE FROM files WHERE organization_id = ?', [orgId]);
  await ds.query('DELETE FROM organizations WHERE id = ?', [orgId]);
  await close();
  rmSync(STORAGE, { recursive: true, force: true });
  rmSync(OUTSIDE, { recursive: true, force: true });
});

const sweepCfg = (e: Record<string, string>) => readSweepConfig(readEnv({ JWT_SECRET: 'x'.repeat(40), DB_NAME: 'd', DB_USER: 'u', DB_PASSWORD: 'p', ...e } as never));

describe('files.orphan-sweep', () => {
  it('config: dry-run by default, grace default 24h, bad values fall back', () => {
    expect(sweepCfg({})).toEqual({ dryRun: true, graceHours: 24, maxSample: 20, maxDelete: 1000 });
    expect(sweepCfg({ FILE_SWEEP_DRY_RUN: 'maybe', FILE_SWEEP_GRACE_HOURS: '-3' }).dryRun).toBe(true);
    expect(sweepCfg({ FILE_SWEEP_DRY_RUN: 'false', FILE_SWEEP_GRACE_HOURS: '48' })).toMatchObject({ dryRun: false, graceHours: 48 });
  });

  it('dry-run reports old orphans in both directions, ignores fresh ones and matched pairs, deletes nothing', async () => {
    const orphanBlob = rel('orphan-blob'); const orphanBlobAbs = blob(orphanBlob, 30);
    const freshBlob = rel('fresh-blob'); const freshBlobAbs = blob(freshBlob, 1);
    const okPath = rel('ok'); const okAbs = blob(okPath, 30); const okId = await row(okPath, 30);
    const softPath = rel('soft'); const softAbs = blob(softPath, 30); await row(softPath, 30, true);
    const orphanRowPath = rel('orphan-row'); const orphanRowId = await row(orphanRowPath, 30);
    const freshRowId = await row(rel('fresh-row'), 1);
    const softMissingId = await row(rel('soft-missing'), 30, true);

    const r = await run();
    expect(r.dryRun).toBe(true);
    expect(r.orphanBlobSample).toEqual([orphanBlob]);
    expect(r.orphanBlobs).toBe(1);
    expect(r.orphanRowSample).toEqual([{ id: orphanRowId, path: orphanRowPath }]);
    expect(r.orphanRows).toBe(1);
    expect(r.deletedBlobs + r.deletedRows).toBe(0);
    expect(JSON.stringify(r)).not.toContain('SECRET-NAME');
    for (const p of [orphanBlobAbs, freshBlobAbs, okAbs, softAbs]) expect(existsSync(p)).toBe(true);
    for (const id of [orphanRowId, freshRowId, okId, softMissingId]) expect(await rowExists(id)).toBe(true);
  });

  it('with deletion enabled only old orphans go; fresh items, matched pairs and soft-deleted rows stay', async () => {
    const softBlobPath = rel('d-soft-blob');
    const orphanBlobAbs = blob(rel('d-orphan-blob'), 30);
    const freshBlobAbs = blob(rel('d-fresh-blob'), 2);
    const okPath = rel('d-ok'); const okAbs = blob(okPath, 30); const okId = await row(okPath, 30);
    const softBlobAbs = blob(softBlobPath, 30); await row(softBlobPath, 30, true); // soft-deleted row owns an old blob
    const orphanRowId = await row(rel('d-orphan-row'), 30);
    const freshRowId = await row(rel('d-fresh-row'), 2);
    const softMissingId = await row(rel('d-soft-missing'), 30, true);

    const r = await run({ dryRun: false });
    expect(r.deletedBlobs).toBeGreaterThanOrEqual(1);
    expect(existsSync(orphanBlobAbs)).toBe(false);
    expect(existsSync(freshBlobAbs)).toBe(true);
    expect(existsSync(okAbs)).toBe(true);
    expect(existsSync(softBlobAbs)).toBe(true);
    expect(await rowExists(orphanRowId)).toBe(false);
    for (const id of [freshRowId, okId, softMissingId]) expect(await rowExists(id)).toBe(true);
    // idempotent
    const again = await run({ dryRun: false });
    expect(again.orphanBlobs + again.orphanRows).toBe(0);
  });

  it('respects maxDelete and a longer grace period', async () => {
    const a = blob(rel('m-a'), 30); const b = blob(rel('m-b'), 30);
    const r = await run({ dryRun: false, maxDelete: 1 });
    expect(r.orphanBlobs).toBe(2);
    expect(r.deletedBlobs).toBe(1);
    expect([a, b].filter(existsSync)).toHaveLength(1);
    const long = await run({ dryRun: false, graceHours: 48 });
    expect(long.orphanBlobs).toBe(0);
  });

  it('never follows symlinks or leaves the storage root', async () => {
    const outsideFile = join(OUTSIDE, 'victim.txt'); writeFileSync(outsideFile, 'x');
    const t = new Date(Date.now() - 100 * H); utimesSync(outsideFile, t, t);
    const dir = storage.resolveContained(`organizations/${orgId}/links`);
    mkdirSync(dir, { recursive: true });
    symlinkSync(OUTSIDE, join(dir, 'dirlink'));
    symlinkSync(outsideFile, join(dir, 'filelink.pdf'));
    const linkRowPath = `organizations/${orgId}/links/filelink.pdf`;
    const linkRowId = await row(linkRowPath, 30); // row whose "blob" is a symlink: present, not missing
    const escapeId = await row(`organizations/${orgId}/../../../etc/passwd`, 30); // escaping path: never touched
    const r = await run({ dryRun: false });
    expect(r.orphanBlobSample.join()).not.toContain('victim');
    expect(existsSync(outsideFile)).toBe(true);
    expect(await rowExists(linkRowId)).toBe(true);
    expect(await rowExists(escapeId)).toBe(true);
  });

  it('guard: empty storage subtree with old live rows reports but deletes no rows', async () => {
    const o = (await ds.getRepository(Organization).save({ code: `SE${Date.now().toString(36)}`.toUpperCase(), name: 'empty' })).id;
    const saved = orgId; orgId = o;
    try {
      const ids = [await row(rel('e1'), 30), await row(rel('e2'), 30)];
      mkdirSync(storage.resolveContained(`organizations/${o}`), { recursive: true }); // exists, but empty
      const dry = await run();
      expect(dry.rowDeleteSuppressed).toBe('no-blobs-seen'); // dry-run shows what a live run would withhold
      const r = await run({ dryRun: false });
      expect(r.orphanRows).toBe(2);
      expect(r.deletedRows).toBe(0);
      expect(r.rowDeleteSuppressed).toBe('no-blobs-seen');
      for (const id of ids) expect(await rowExists(id)).toBe(true);
    } finally { await ds.query('DELETE FROM files WHERE organization_id = ?', [o]); await ds.query('DELETE FROM organizations WHERE id = ?', [o]); orgId = saved; }
  });

  it('guard: majority of checked rows missing (>=10 checked) deletes no rows', async () => {
    const o = (await ds.getRepository(Organization).save({ code: `SM${Date.now().toString(36)}`.toUpperCase(), name: 'maj' })).id;
    const saved = orgId; orgId = o;
    try {
      const ids: string[] = [];
      for (let i = 0; i < 12; i++) ids.push(await row(rel(`mm${i}`), 30));
      for (let i = 0; i < 2; i++) { const p = rel(`mk${i}`); blob(p, 30); ids.push(await row(p, 30)); }
      const r = await run({ dryRun: false });
      expect(r.rowsChecked).toBe(14);
      expect(r.orphanRows).toBe(12);
      expect(r.deletedRows).toBe(0);
      expect(r.rowDeleteSuppressed).toBe('majority-missing');
      for (const id of ids) expect(await rowExists(id)).toBe(true);
    } finally { await ds.query('DELETE FROM files WHERE organization_id = ?', [o]); await ds.query('DELETE FROM organizations WHERE id = ?', [o]); orgId = saved; }
  });

  it('guard: an unreadable directory is counted in scanErrors and suppresses row deletion', async () => {
    const o = (await ds.getRepository(Organization).save({ code: `SR${Date.now().toString(36)}`.toUpperCase(), name: 'err' })).id;
    const saved = orgId; orgId = o;
    const locked = storage.resolveContained(`organizations/${o}/locked`);
    try {
      blob(rel('keep'), 30);
      mkdirSync(locked, { recursive: true });
      const id = await row(rel('gone'), 30);
      chmodSync(locked, 0o000);
      const r = await run({ dryRun: false });
      if (process.getuid?.() === 0) return; // root: chmod does not block readdir
      expect(r.scanErrors).toBeGreaterThan(0);
      expect(r.rowDeleteSuppressed).toBe('scan-errors');
      expect(r.deletedRows).toBe(0);
      expect(await rowExists(id)).toBe(true);
    } finally { chmodSync(locked, 0o700); await ds.query('DELETE FROM files WHERE organization_id = ?', [o]); await ds.query('DELETE FROM organizations WHERE id = ?', [o]); orgId = saved; }
  });

  it('skips the row direction when the storage subtree is unreadable', async () => {
    const r = await sweepOrphanFiles(ds, storage, cfg({ dryRun: false }), Date.now(), '999999999999');
    expect(r.rowScanSkipped).toBe(true);
    expect(r.deletedRows).toBe(0);
  });

  it('is registered in the worker with a daily schedule and runs through the processor (dry-run by default)', async () => {
    expect(Reflect.getMetadata('imports', WorkerModule)).toContain(FilesWorkerModule);
    expect(Reflect.getMetadata('providers', FilesWorkerModule)).toContain(OrphanSweepProcessor);
    const proc = new OrphanSweepProcessor(app0.get(AppConfig), ds, storage);
    const sched = (proc as unknown as { schedules: Array<{ id: string; pattern: string; jobName: string }> }).schedules;
    expect(sched).toEqual([{ id: 'files-orphan-sweep-daily', pattern: '15 4 * * *', jobName: 'files.orphan-sweep' }]);
    const abs = blob(rel('proc-orphan'), 30);
    delete process.env.FILE_SWEEP_DRY_RUN;
    const out = (await proc.run({ id: '1', name: 'files.orphan-sweep', data: {} } as never)) as { dryRun: boolean; orphanBlobs: number };
    expect(out.dryRun).toBe(true);
    expect(out.orphanBlobs).toBeGreaterThanOrEqual(1);
    expect(existsSync(abs)).toBe(true);
  });
});
