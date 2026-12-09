import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { createReadStream, type ReadStream } from 'node:fs';
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { APP_ENV } from '../../config/config.module';
import type { AppEnv } from '../../config/env';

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
  constructor(@Inject(APP_ENV) env: AppEnv) {
    this.root = resolve(env.storageRoot);
  }

  /** Resolves a relative path under the root; throws if it escapes. */
  resolveContained(relativePath: string): string {
    if (isAbsolute(relativePath)) throw new Error('Path escapes storage root');
    const abs = resolve(this.root, relativePath);
    const rel = relative(this.root, abs);
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) throw new Error('Path escapes storage root');
    return abs;
  }

  /** organizations/{orgId}/{module}/{yyyy}/{mm}/{uuid}.ext — orgId comes from the JWT (digits only). */
  buildRelativePath(organizationId: string, module: FileModule, originalName: string, now = new Date()): { storedName: string; relativePath: string } {
    if (!/^\d+$/.test(organizationId)) throw new Error('Invalid organization id');
    const storedName = `${randomUUID()}${safeExtension(originalName)}`;
    const yyyy = String(now.getUTCFullYear());
    const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
    return { storedName, relativePath: ['organizations', organizationId, module, yyyy, mm, storedName].join('/') };
  }

  async write(relativePath: string, data: Buffer): Promise<void> {
    const abs = this.resolveContained(relativePath);
    await mkdir(dirname(abs), { recursive: true });
    await writeFile(abs, data, { flag: 'wx' });
  }

  async remove(relativePath: string): Promise<void> {
    await unlink(this.resolveContained(relativePath)).catch(() => undefined);
  }

  /** Opens a regular file for streaming; throws (ENOENT or containment) if it is missing or not a file. */
  async open(relativePath: string): Promise<ReadStream> {
    const abs = this.resolveContained(relativePath);
    if (!(await stat(abs)).isFile()) throw new Error('Not a file');
    return createReadStream(abs);
  }
}
