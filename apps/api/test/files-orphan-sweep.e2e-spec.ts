import 'reflect-metadata';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Logger } from '@nestjs/common';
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
import { readSweepConfig, sweepOrphanFiles, sweepStagingUploads, type SweepConfig } from '../src/modules/files/worker/orphan-sweep';

loadEnv();
const STORAGE = mkdtempSync(join(tmpdir(), 'dt-sweep-test-'));
const OUTSIDE = mkdtempSync(join(tmpdir(), 'dt-sweep-outside-'));
process.env.STORAGE_ROOT = STORAGE;

const H = 3_600_000;
const cfg = (over: Partial<SweepConfig> = {}): SweepConfig => ({ dryRun: true, graceHours: 24, maxSample: 100, maxDelete: 1000, reclaimDeleted: false, ...over });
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
  await ds.getRepository(File).update(f.id, { createdAt: new Date(Date.now() - ageH * H), deletedAt: deleted ? new Date() : null });
  return f.id;
};
const run = (over: Partial<SweepConfig> = {}) => sweepOrphanFiles(ds, storage, cfg(over), Date.now(), orgId);
const rowExists = async (id: string) => (await ds.getRepository(File).count({ where: { id }, withDeleted: true })) === 1;
const cleanupOrg = async (id: string) => {
  if (!id) return;
  await ds.getRepository(File).delete({ organizationId: id });
  await ds.getRepository(Organization).delete({ id });
};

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
  await cleanupOrg(orgId);
  await close();
  rmSync(STORAGE, { recursive: true, force: true });
  rmSync(OUTSIDE, { recursive: true, force: true });
});

const sweepCfg = (e: Record<string, string>) => readSweepConfig(readEnv({ JWT_SECRET: 'x'.repeat(40), DB_NAME: 'd', DB_USER: 'u', DB_PASSWORD: 'p', ...e } as never));

describe('files.orphan-sweep', () => {
  it('config: dry-run by default, grace default 24h, bad values fall back', () => {
    expect(sweepCfg({})).toEqual({ dryRun: true, graceHours: 24, maxSample: 20, maxDelete: 1000, reclaimDeleted: false });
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
    } finally { await cleanupOrg(o); orgId = saved; }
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
    } finally { await cleanupOrg(o); orgId = saved; }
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
    } finally { chmodSync(locked, 0o700); await cleanupOrg(o); orgId = saved; }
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

/** A row soft-deleted `deletedAgoH` hours ago (created long before) with a blob on disk. */
const deletedRow = async (path: string, deletedAgoH: number, withBlob = true) => {
  const abs = withBlob ? blob(path, 100) : storage.resolveContained(path);
  const id = await row(path, 100);
  await ds.getRepository(File).update(id, { deletedAt: new Date(Date.now() - deletedAgoH * H) });
  return { id, abs };
};

describe('files.orphan-sweep: reclaim of soft-deleted blobs (#15)', () => {
  it('config: only an exact "true" (trimmed) enables reclaim; anything else is off', () => {
    expect(sweepCfg({}).reclaimDeleted).toBe(false);
    for (const v of ['', 'TRUE', 'True', '1', 'yes', 'on', 'enabled', 'false', 'tru']) expect(sweepCfg({ FILE_SWEEP_RECLAIM_DELETED: v }).reclaimDeleted).toBe(false);
    expect(sweepCfg({ FILE_SWEEP_RECLAIM_DELETED: 'true' }).reclaimDeleted).toBe(true);
    expect(sweepCfg({ FILE_SWEEP_RECLAIM_DELETED: ' true ' }).reclaimDeleted).toBe(true);
  });

  it('defaults delete nothing and report counts; one switch alone deletes nothing', async () => {
    const old = await deletedRow(rel('rc-old'), 30);
    for (const over of [{}, { dryRun: true, reclaimDeleted: true }, { dryRun: false, reclaimDeleted: false }] as Array<Partial<SweepConfig>>) {
      const r = await run(over);
      expect(r.softDeletedBlobs).toBe(1);
      expect(r.softDeletedBlobSample).toEqual([{ id: old.id, path: expect.stringContaining('rc-old') }]);
      expect(r.reclaimedBlobs).toBe(0);
      expect(existsSync(old.abs)).toBe(true);
    }
    await ds.getRepository(File).delete({ id: old.id });
  });

  it('both switches on: only blobs of rows soft-deleted beyond the grace period go; rows stay; live and fresh-deleted blobs stay', async () => {
    const old = await deletedRow(rel('rc2-old'), 30);
    const fresh = await deletedRow(rel('rc2-fresh'), 2);
    const livePath = rel('rc2-live'); const liveAbs = blob(livePath, 100); const liveId = await row(livePath, 100);
    const r = await run({ dryRun: false, reclaimDeleted: true });
    expect(r.reclaimedBlobs).toBe(1);
    expect(existsSync(old.abs)).toBe(false);
    expect(existsSync(fresh.abs)).toBe(true);
    expect(existsSync(liveAbs)).toBe(true);
    expect(await rowExists(old.id)).toBe(true); // only the blob is reclaimed
    const again = await run({ dryRun: false, reclaimDeleted: true }); // idempotent: nothing left to reclaim
    expect(again.softDeletedBlobs).toBe(0);
    expect(again.reclaimedBlobs).toBe(0);
    for (const id of [old.id, fresh.id, liveId]) await ds.getRepository(File).delete({ id });
  });

  it('respects maxDelete', async () => {
    const a = await deletedRow(rel('rc3-a'), 30); const b = await deletedRow(rel('rc3-b'), 30);
    const r = await run({ dryRun: false, reclaimDeleted: true, maxDelete: 1 });
    expect(r.softDeletedBlobs).toBe(2);
    expect(r.reclaimedBlobs).toBe(1);
    expect([existsSync(a.abs), existsSync(b.abs)].filter(Boolean)).toHaveLength(1);
    for (const id of [a.id, b.id]) await ds.getRepository(File).delete({ id });
  });

  it('never follows symlinks: a symlinked blob path and its target are left alone', async () => {
    const target = join(OUTSIDE, 'rc-target.txt');
    writeFileSync(target, 'precious');
    const path = rel('rc-link');
    const abs = storage.resolveContained(path);
    mkdirSync(dirname(abs), { recursive: true });
    symlinkSync(target, abs);
    const id = await row(path, 100);
    await ds.getRepository(File).update(id, { deletedAt: new Date(Date.now() - 30 * H) });
    const r = await run({ dryRun: false, reclaimDeleted: true });
    expect(r.softDeletedBlobs).toBe(0);
    expect(r.reclaimedBlobs).toBe(0);
    expect(existsSync(target)).toBe(true);
    expect(existsSync(abs)).toBe(true);
    await ds.getRepository(File).delete({ id });
  });

  it('a row whose path is outside its own organization prefix is skipped and logged, nothing unlinked (#376)', async () => {
    const warn = jest.spyOn(Logger, 'warn').mockImplementation(() => undefined);
    try {
      const path = `organizations/${Number(orgId) + 999999}/documents/2026/01/foreign-${++n}.pdf`; // another org's prefix
      const abs = blob(path, 100);
      const id = await row(path, 100);
      await ds.getRepository(File).update(id, { deletedAt: new Date(Date.now() - 30 * H) });
      const r = await run({ dryRun: false, reclaimDeleted: true });
      expect(r.softDeletedBlobs).toBe(0);
      expect(r.reclaimedBlobs).toBe(0);
      expect(existsSync(abs)).toBe(true);
      expect(warn.mock.calls.some(([m]) => String(m).includes(`reclaim skipped file ${id}`))).toBe(true);
      await ds.getRepository(File).delete({ id });
    } finally { warn.mockRestore(); }
  });

  it('a path that escapes the storage root is never touched', async () => {
    const id = await row('organizations/../../etc/passwd-like', 100);
    await ds.getRepository(File).update(id, { deletedAt: new Date(Date.now() - 30 * H) });
    const r = await run({ dryRun: false, reclaimDeleted: true });
    expect(r.softDeletedBlobs).toBe(0);
    await ds.getRepository(File).delete({ id });
  });

  it('a live row that owns the same path keeps the blob', async () => {
    const path = rel('rc-shared');
    const del = await deletedRow(path, 30);
    const live = await row(path, 100);
    const r = await run({ dryRun: false, reclaimDeleted: true });
    expect(r.reclaimedBlobs).toBe(0);
    expect(existsSync(del.abs)).toBe(true);
    for (const id of [del.id, live]) await ds.getRepository(File).delete({ id });
  });

  it('guard: majority of live rows missing withholds reclaim (reported, nothing deleted)', async () => {
    const o = (await ds.getRepository(Organization).save({ code: `SX${Date.now().toString(36)}`.toUpperCase(), name: 'rcmaj' })).id;
    const saved = orgId; orgId = o;
    try {
      for (let i = 0; i < 12; i++) await row(rel(`rm${i}`), 30);
      const d = await deletedRow(rel('rc-guard'), 30);
      const r = await run({ dryRun: false, reclaimDeleted: true });
      expect(r.rowDeleteSuppressed).toBe('majority-missing');
      expect(r.reclaimSuppressed).toBe('majority-missing');
      expect(r.softDeletedBlobs).toBe(1);
      expect(r.reclaimedBlobs).toBe(0);
      expect(existsSync(d.abs)).toBe(true);
    } finally { await cleanupOrg(o); orgId = saved; }
  });

  it('guard: an unreadable directory (scanErrors) withholds reclaim', async () => {
    const o = (await ds.getRepository(Organization).save({ code: `SY${Date.now().toString(36)}`.toUpperCase(), name: 'rcerr' })).id;
    const saved = orgId; orgId = o;
    const locked = storage.resolveContained(`organizations/${o}/locked`);
    try {
      const d = await deletedRow(rel('rc-err'), 30);
      mkdirSync(locked, { recursive: true });
      chmodSync(locked, 0o000);
      const r = await run({ dryRun: false, reclaimDeleted: true });
      if (process.getuid?.() === 0) return; // root: chmod does not block readdir
      expect(r.scanErrors).toBeGreaterThan(0);
      expect(r.reclaimSuppressed).toBe('scan-errors');
      expect(r.reclaimedBlobs).toBe(0);
      expect(existsSync(d.abs)).toBe(true);
    } finally { chmodSync(locked, 0o700); await cleanupOrg(o); orgId = saved; }
  });

  it('the processor reclaims nothing under the default env', async () => {
    const d = await deletedRow(rel('rc-proc'), 30);
    delete process.env.FILE_SWEEP_DRY_RUN; delete process.env.FILE_SWEEP_RECLAIM_DELETED;
    const proc = new OrphanSweepProcessor(app0.get(AppConfig), ds, storage);
    const out = (await proc.run({ id: '1', name: 'files.orphan-sweep', data: {} } as never)) as { reclaimedBlobs: number; softDeletedBlobs: number };
    expect(out.softDeletedBlobs).toBeGreaterThanOrEqual(1);
    expect(out.reclaimedBlobs).toBe(0);
    expect(existsSync(d.abs)).toBe(true);
    await ds.getRepository(File).delete({ id: d.id });
  });
});

describe('files.orphan-sweep: staging dir (.tmp-uploads) age sweep (#15)', () => {
  const stagingDir = () => storage.uploadTmpDir;
  const put = (name: string, ageH: number) => {
    mkdirSync(stagingDir(), { recursive: true });
    const abs = join(stagingDir(), name);
    writeFileSync(abs, 'x');
    const t = new Date(Date.now() - ageH * H);
    utimesSync(abs, t, t);
    return abs;
  };
  const scfg = (over: Partial<SweepConfig> = {}) => ({ dryRun: true, graceHours: 24, maxSample: 100, maxDelete: 1000, ...over });

  it('dry-run by default: reports stale regular files, deletes nothing', async () => {
    const stale = put('st-stale', 30);
    const r = await sweepStagingUploads(storage, scfg());
    expect(r.staleFiles).toBeGreaterThanOrEqual(1);
    expect(r.staleSample).toContain('st-stale');
    expect(r.deletedFiles).toBe(0);
    expect(existsSync(stale)).toBe(true);
  });

  it('with dry-run off deletes only old regular files; fresh files, symlinks and directories stay', async () => {
    const stale = put('st2-stale', 30);
    const fresh = put('st2-fresh', 1);
    const target = join(OUTSIDE, 'st-target.txt');
    writeFileSync(target, 'precious');
    const old = new Date(Date.now() - 30 * H);
    const link = join(stagingDir(), 'st2-link');
    symlinkSync(target, link);
    const dir = join(stagingDir(), 'st2-dir');
    mkdirSync(dir, { recursive: true });
    const nested = join(dir, 'nested');
    writeFileSync(nested, 'x');
    utimesSync(nested, old, old);
    utimesSync(dir, old, old);
    const r = await sweepStagingUploads(storage, scfg({ dryRun: false }));
    expect(r.deletedFiles).toBeGreaterThanOrEqual(1);
    expect(existsSync(stale)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
    expect(existsSync(link)).toBe(true); // symlink untouched
    expect(existsSync(target)).toBe(true);
    expect(existsSync(nested)).toBe(true); // never recurses
    expect(existsSync(dir)).toBe(true);
  });

  it('respects maxDelete and a longer grace period; a missing staging dir is fine', async () => {
    const a = put('st3-a', 30); const b = put('st3-b', 30);
    const r = await sweepStagingUploads(storage, scfg({ dryRun: false, maxDelete: 1, graceHours: 48 }));
    expect(r.deletedFiles).toBe(0); // 30h < 48h grace
    expect(existsSync(a) && existsSync(b)).toBe(true);
    const r2 = await sweepStagingUploads(storage, scfg({ dryRun: false, maxDelete: 1 }));
    expect(r2.deletedFiles).toBe(1);
    expect(existsSync(a) !== existsSync(b)).toBe(true);
    rmSync(stagingDir(), { recursive: true, force: true });
    expect((await sweepStagingUploads(storage, scfg({ dryRun: false }))).entries).toBe(0);
  });
});
