import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { createReadStream, lstatSync, realpathSync, type ReadStream } from 'node:fs';
import { mkdir, rename, stat, unlink } from 'node:fs/promises';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { APP_ENV } from '../../config/config.module';
import type { AppEnv } from '../../config/env';

/** Staging dir name under the storage root (see FileStorageService.uploadTmpDir). */
export const UPLOAD_TMP_DIR = '.tmp-uploads';

/** Whitelist of `module` values accepted on upload (also a path segment). */
export const FILE_MODULES = [
  'customers', 'leads', 'surveys', 'quotations', 'projects', 'sites', 'inventory', 'documents',
  'devices', 'alerts', 'tickets', 'maintenance', 'reports', 'general',
] as const;
export type FileModule = (typeof FILE_MODULES)[number];

export function safeExtension(originalName: string): string {
  const ext = extname(originalName).slice(1).toLowerCase();
  return /^[a-z0-9]{1,10}$/.test(ext) ? `.${ext}` : '';
}

/** Local disk storage rooted at STORAGE_ROOT (outside the source tree). All paths are contained. */
@Injectable()
export class FileStorageService {
  private readonly root: string;
  private readonly log = new Logger(FileStorageService.name);
  constructor(@Inject(APP_ENV) env: AppEnv) {
    this.root = resolve(env.storageRoot);
  }

  /**
   * Staging directory for in-flight uploads. Inside the storage root (same filesystem, so the final move is an atomic
   * rename) but outside `organizations/`, so the orphan sweeper never scans it.
   */
  get uploadTmpDir(): string {
    return resolve(this.root, UPLOAD_TMP_DIR);
  }

  /** Resolves a relative path under the root; throws if it escapes. */
  resolveContained(relativePath: string): string {
    if (isAbsolute(relativePath)) throw new Error('Path escapes storage root');
    const abs = resolve(this.root, relativePath);
    const rel = relative(this.root, abs);
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) throw new Error('Path escapes storage root');
    this.assertAncestorsContained(abs);
    return abs;
  }

  /**
   * Defence in depth: no EXISTING directory between the root and the target may be a symlink or realpath outside the root.
   * Missing directories are fine (first upload into a new org/entity dir); the nearest existing ancestor must stay inside
   * the realpath of the root. The root itself may be a symlink (deployment choice).
   */
  private assertAncestorsContained(abs: string): void {
    let rootReal: string;
    try { rootReal = realpathSync(this.root); } catch { return; } // root missing: nothing under it exists yet
    let nearestExisting: string | null = null;
    for (let dir = dirname(abs); dir !== this.root && dir !== dirname(dir); dir = dirname(dir)) {
      let st;
      try { st = lstatSync(dir); } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (code === 'ENOENT' || code === 'ENOTDIR') continue;
        throw new Error('Path escapes storage root');
      }
      if (st.isSymbolicLink()) throw new Error('Path escapes storage root');
      nearestExisting ??= dir;
    }
    if (!nearestExisting) return;
    let real: string;
    try { real = realpathSync(nearestExisting); } catch { throw new Error('Path escapes storage root'); }
    const rel = relative(rootReal, real);
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('Path escapes storage root');
  }

  /** organizations/{orgId}/{module}/{yyyy}/{mm}/{uuid}.ext — orgId comes from the JWT (digits only). */
  buildRelativePath(organizationId: string, module: FileModule, originalName: string, now = new Date()): { storedName: string; relativePath: string } {
    if (!/^\d+$/.test(organizationId)) throw new Error('Invalid organization id');
    const storedName = `${randomUUID()}${safeExtension(originalName)}`;
    const yyyy = String(now.getUTCFullYear());
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    return { storedName, relativePath: ['organizations', organizationId, module, yyyy, mm, storedName].join('/') };
  }

  /** Atomically moves a staged upload (absolute path inside the staging dir) to its final relative path. */
  async commitUpload(stagedAbs: string, relativePath: string): Promise<void> {
    const staged = resolve(stagedAbs);
    if (dirname(staged) !== this.uploadTmpDir) throw new Error('Staged upload is outside the staging directory');
    const abs = this.resolveContained(relativePath);
    await mkdir(dirname(abs), { recursive: true });
    await rename(staged, abs);
  }

  /** Best-effort removal of a staged upload that was rejected before commit; never throws. */
  async discardStaged(stagedAbs: string): Promise<void> {
    const staged = resolve(stagedAbs);
    if (dirname(staged) !== this.uploadTmpDir) return;
    await unlink(staged).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') this.log.warn(`could not discard staged upload ${staged}: ${e.code ?? e.message}`);
    });
  }

  /** Best-effort blob removal: never throws; a missing blob (ENOENT) is only noted, any other failure is a warning. */
  async remove(relativePath: string): Promise<void> {
    try {
      await unlink(this.resolveContained(relativePath));
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === 'ENOENT') this.log.log(`blob already missing: ${relativePath}`);
      else this.log.warn(`could not remove blob ${relativePath}: ${code ?? (e as Error).message}`);
    }
  }

  /** Opens a regular file for streaming; throws (ENOENT or containment) if it is missing or not a file. */
  async open(relativePath: string): Promise<ReadStream> {
    const abs = this.resolveContained(relativePath);
    if (!(await stat(abs)).isFile()) throw new Error('Not a file');
    return createReadStream(abs);
  }
}
