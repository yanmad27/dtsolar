import { Logger } from '@nestjs/common';
import { lstat, readdir, unlink } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import type { DataSource } from 'typeorm';
import { File } from '../../../database/entities/file.entity';
import type { FileStorageService } from '../file-storage.service';

export const FILES_QUEUE = 'files';
export const JOB_FILES_ORPHAN_SWEEP = 'files.orphan-sweep';
/** Only this subtree of the storage root is ever scanned (see FileStorageService.buildRelativePath). */
export const SWEEP_SUBTREE = 'organizations';
const BATCH = 500;

export interface SweepConfig {
  /** Default true: only report. Deletion needs FILE_SWEEP_DRY_RUN=false (or 0/no/off). */
  dryRun: boolean;
  /** Blobs (mtime) and rows (createdAt) newer than this are never reported or deleted. Default 24, min 1. */
  graceHours: number;
  /** Max ids/paths per direction in the log summary. */
  maxSample: number;
  /** Max deletions per direction per run (safety valve). */
  maxDelete: number;
}

const intIn = (v: string | undefined, def: number, min: number, max: number): number => {
  const n = v === undefined || v.trim() === '' ? NaN : Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : def;
};
export function readSweepConfig(env: NodeJS.ProcessEnv = process.env): SweepConfig {
  const raw = env.FILE_SWEEP_DRY_RUN?.trim().toLowerCase();
  return {
    dryRun: !(raw === 'false' || raw === '0' || raw === 'no' || raw === 'off'),
    graceHours: intIn(env.FILE_SWEEP_GRACE_HOURS, 24, 1, 24 * 365),
    maxSample: intIn(env.FILE_SWEEP_MAX_SAMPLE, 20, 0, 200),
    maxDelete: intIn(env.FILE_SWEEP_MAX_DELETE, 1000, 0, 100_000),
  };
}

export interface SweepResult {
  dryRun: boolean;
  cutoff: string;
  /** Regular files seen under the swept subtree (any age). */
  blobsScanned: number;
  /** Blobs older than the grace period with no `files` row (soft-deleted rows count as a row). */
  orphanBlobs: number;
  orphanBlobSample: string[];
  /** Live (not soft-deleted) rows older than the grace period whose blob is missing. */
  rowsChecked: number;
  orphanRows: number;
  orphanRowSample: Array<{ id: string; path: string }>;
  deletedBlobs: number;
  deletedRows: number;
  /** Row direction skipped because the storage subtree is unreadable (avoids "everything is missing"). */
  rowScanSkipped: boolean;
  /** Directories the walk could not read; any > 0 suppresses row deletion. */
  scanErrors: number;
  /** Why row deletion is (live run) or would be (dry-run) withheld; reporting continues. */
  rowDeleteSuppressed?: 'no-blobs-seen' | 'scan-errors' | 'majority-missing';
}

const posix = (p: string) => p.split(sep).join('/');

/** Walks `dir` without following symlinks; yields regular files only. */
async function* walk(dir: string, errors: { n: number }): AsyncGenerator<{ abs: string; mtimeMs: number }> {
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop() as string;
    let entries;
    try { entries = await readdir(d, { withFileTypes: true }); } catch { errors.n++; continue; }
    for (const e of entries) {
      const abs = join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { stack.push(abs); continue; }
      if (!e.isFile()) continue;
      try {
        const st = await lstat(abs);
        if (st.isFile()) yield { abs, mtimeMs: st.mtimeMs };
      } catch { /* vanished */ }
    }
  }
}

/** A path counts as present unless lstat says it is definitely absent (EACCES/EIO etc. => present, never deleted). */
const isPresent = (abs: string): Promise<boolean> =>
  lstat(abs).then(() => true, (e: NodeJS.ErrnoException) => e.code !== 'ENOENT' && e.code !== 'ENOTDIR');

/** Contained absolute path or null (invalid / escaping paths are never touched). */
function contained(storage: FileStorageService, rel: string): string | null {
  try { return storage.resolveContained(rel); } catch { return null; }
}

/**
 * Finds blobs without metadata and metadata without blobs. Detection-first: with `dryRun` nothing is deleted.
 * Soft-deleted rows: their blob is NOT an orphan (the row still owns it), and a soft-deleted row is never reported as
 * missing-blob; whoever hard-deletes soft-deleted files owns that cleanup.
 * `onlyOrganizationId` (tests / manual runs) narrows both directions to one tenant; the scheduled job sweeps all.
 * Portable: TypeORM repository/QueryBuilder only.
 */
export async function sweepOrphanFiles(ds: DataSource, storage: FileStorageService, cfg: SweepConfig, now = Date.now(), onlyOrganizationId?: string): Promise<SweepResult> {
  const cutoffMs = now - cfg.graceHours * 3_600_000;
  const cutoff = new Date(cutoffMs);
  const repo = ds.getRepository(File);
  const res: SweepResult = {
    dryRun: cfg.dryRun, cutoff: cutoff.toISOString(), blobsScanned: 0, orphanBlobs: 0, orphanBlobSample: [], rowsChecked: 0, orphanRows: 0,
    orphanRowSample: [], deletedBlobs: 0, deletedRows: 0, rowScanSkipped: false, scanErrors: 0,
  };
  const walkErrors = { n: 0 };
  if (onlyOrganizationId !== undefined && !/^\d+$/.test(onlyOrganizationId)) throw new Error('invalid organization id');
  const base = onlyOrganizationId ? `${SWEEP_SUBTREE}/${onlyOrganizationId}` : SWEEP_SUBTREE;
  const subtree = contained(storage, base);
  if (!subtree) throw new Error('storage subtree not resolvable');

  // Direction 1: blob without row.
  const subtreeReadable = await readdir(subtree).then(() => true, () => false);
  let batch: Array<{ abs: string; rel: string }> = [];
  const flushBlobs = async () => {
    if (!batch.length) return;
    const rows = await repo.createQueryBuilder('f').withDeleted().select(['f.id', 'f.relativePath'])
      .where('f.relativePath IN (:...paths)', { paths: batch.map((b) => b.rel) }).getMany();
    const known = new Set(rows.map((r) => r.relativePath));
    for (const b of batch) {
      if (known.has(b.rel)) continue;
      res.orphanBlobs++;
      if (res.orphanBlobSample.length < cfg.maxSample) res.orphanBlobSample.push(b.rel);
      if (!cfg.dryRun && res.deletedBlobs < cfg.maxDelete) {
        // Re-check right before unlinking: still a regular file, still old, and no row appeared meanwhile.
        const st = await lstat(b.abs).catch(() => null);
        if (!st || !st.isFile() || st.mtimeMs >= cutoffMs) continue;
        if (await repo.createQueryBuilder('f').withDeleted().where('f.relativePath = :p', { p: b.rel }).getCount()) continue;
        await unlink(b.abs).then(() => { res.deletedBlobs++; }, () => undefined);
      }
    }
    batch = [];
  };
  for await (const f of walk(subtree, walkErrors)) {
    res.blobsScanned++;
    if (f.mtimeMs >= cutoffMs) continue;
    batch.push({ abs: f.abs, rel: `${base}/${posix(relative(subtree, f.abs))}` });
    if (batch.length >= BATCH) await flushBlobs();
  }
  await flushBlobs();
  res.scanErrors = walkErrors.n;

  // Direction 2: live row without blob (keyset pagination by id).
  if (!subtreeReadable) { res.rowScanSkipped = true; return res; }
  const toDelete: Array<{ id: string; abs: string }> = [];
  let lastId = '0';
  for (;;) {
    const qb = repo.createQueryBuilder('f').select(['f.id', 'f.relativePath', 'f.createdAt'])
      .where('f.id > :lastId', { lastId }).andWhere('f.createdAt < :cutoff', { cutoff });
    if (onlyOrganizationId) qb.andWhere('f.organizationId = :org', { org: onlyOrganizationId });
    const rows = await qb.orderBy('f.id', 'ASC').limit(BATCH).getMany();
    if (!rows.length) break;
    lastId = rows[rows.length - 1].id;
    for (const r of rows) {
      res.rowsChecked++;
      const abs = contained(storage, r.relativePath);
      if (!abs) continue; // invalid path: leave alone
      // lstat: a dangling or replaced path is judged without following links; any existing entry counts as present.
      if (await isPresent(abs)) continue;
      res.orphanRows++;
      if (res.orphanRowSample.length < cfg.maxSample) res.orphanRowSample.push({ id: r.id, path: r.relativePath });
      if (!cfg.dryRun && toDelete.length < cfg.maxDelete) toDelete.push({ id: r.id, abs });
    }
  }

  // Deletion guards: a wrong/empty/remounted storage root or a partial walk makes live rows look orphaned.
  if (res.orphanRows > 0) {
    if (res.scanErrors > 0) res.rowDeleteSuppressed = 'scan-errors';
    else if (res.blobsScanned === 0 && res.rowsChecked > 0) res.rowDeleteSuppressed = 'no-blobs-seen';
    else if (res.rowsChecked >= 10 && res.orphanRows / res.rowsChecked > 0.5) res.rowDeleteSuppressed = 'majority-missing';
    if (res.rowDeleteSuppressed) {
      const msg = `files.orphan-sweep: row deletion ${cfg.dryRun ? 'would be' : 'was'} suppressed (${res.rowDeleteSuppressed}); ${res.orphanRows}/${res.rowsChecked} rows missing, ${res.blobsScanned} blobs seen, ${res.scanErrors} scan errors. Check STORAGE_ROOT.`;
      if (cfg.dryRun) Logger.log(msg, 'OrphanSweep'); else Logger.warn(msg, 'OrphanSweep');
    } else if (!cfg.dryRun) {
      for (const d of toDelete) {
        if (await isPresent(d.abs)) continue; // reappeared
        const del = await repo.createQueryBuilder().delete().from(File)
          .where('id = :id', { id: d.id }).andWhere('createdAt < :cutoff', { cutoff }).andWhere('deletedAt IS NULL').execute();
        res.deletedRows += del.affected ?? 0;
      }
    }
  }
  return res;
}
