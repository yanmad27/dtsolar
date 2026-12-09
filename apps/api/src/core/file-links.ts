import { Injectable } from '@nestjs/common';
import { DataSource, type EntityTarget } from 'typeorm';
import type { AuthUser } from '../common/decorators';
import { File } from '../database/entities/file.entity';
import { appError } from './errors';
import { assertOwned } from './tenant-crud.service';
import type { TenantEntity } from './tenant.entity';

/** Extra per-entity authorization for linked files; runs after the org check. Return false → 404. */
export type CanAccess = (user: AuthUser, entityId: string) => boolean | Promise<boolean>;

const TYPE_RE = /^[a-z0-9_-]{1,50}$/;

/**
 * Which `entityType` values a file may be linked to, and the tenant entity behind each. A feature registers its own in
 * its module constructor, e.g. `registry.register('site', Site)` – never trust `entityType`/`entityId` from a request.
 */
@Injectable()
export class FileLinkRegistry {
  private readonly map = new Map<string, EntityTarget<TenantEntity>>();
  private readonly access = new Map<string, CanAccess>();
  /** `opts.canAccess` adds a per-entity rule on top of the org check (e.g. technicians only on assigned tickets). */
  register(entityType: string, entity: EntityTarget<TenantEntity>, opts: { canAccess?: CanAccess } = {}): void {
    if (!TYPE_RE.test(entityType)) throw new Error(`FileLinkRegistry: invalid entityType "${entityType}"`);
    const prev = this.map.get(entityType);
    if (prev && prev !== entity) throw new Error(`FileLinkRegistry: entityType "${entityType}" already registered for another entity`);
    this.map.set(entityType, entity);
    if (opts.canAccess) this.access.set(entityType, opts.canAccess);
  }
  canAccess(entityType: string): CanAccess | undefined {
    return this.access.get(entityType);
  }
  get(entityType: string): EntityTarget<TenantEntity> | undefined {
    return this.map.get(entityType);
  }
  types(): string[] {
    return [...this.map.keys()].sort();
  }
}

/** Links files to entities only after proving the entity belongs to the caller's organization. */
@Injectable()
export class FileLinkService {
  constructor(private readonly registry: FileLinkRegistry, private readonly ds: DataSource) {}

  /** 400 unless `entityType` is registered (also for uploads that carry no entityId yet). */
  assertType(entityType: string): void {
    if (!this.registry.get(entityType)) throw appError('VALIDATION', `Loại đối tượng "${entityType}" không hỗ trợ đính kèm tệp`);
  }

  /** 400 for an unregistered entityType; 404 when the entity is missing, malformed or belongs to another org. */
  async assertLinkable(user: AuthUser, entityType: string, entityId: unknown): Promise<void> {
    this.assertType(entityType);
    await assertOwned(this.ds.manager, this.registry.get(entityType)!, entityId, user.organizationId, 'Không tìm thấy đối tượng để đính kèm');
    await this.assertAccess(user, entityType, String(entityId));
  }

  /** Applies only the registered `canAccess` rule (no existence check): used for download/delete of already linked files. */
  async assertAccess(user: AuthUser, entityType: string, entityId: string): Promise<void> {
    const rule = this.registry.canAccess(entityType);
    if (rule && !(await rule(user, entityId))) throw appError('NOT_FOUND', 'Không tìm thấy đối tượng để đính kèm');
  }

  /** Re-point an existing file of the caller's org at an entity (after the same ownership check). */
  async link(user: AuthUser, fileId: string, entityType: string, entityId: string): Promise<File> {
    const files = this.ds.getRepository(File);
    const file = await assertOwned(this.ds.manager, File, fileId, user.organizationId, 'Không tìm thấy tệp');
    await this.assertLinkable(user, entityType, entityId);
    file.entityType = entityType;
    file.entityId = entityId;
    file.updatedBy = user.userId;
    return files.save(file);
  }
}
