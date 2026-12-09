import { ConflictException, Injectable } from '@nestjs/common';
import type { DeepPartial, EntityManager, EntityTarget, Repository, SelectQueryBuilder } from 'typeorm';
import type { AuthUser } from '../common/decorators';
import { appError, isDupKey } from './errors';
import { isDecimalId } from './validators';
import { paginate, type PageOptions, type PageQuery } from './pagination';
import type { TenantEntity } from './tenant.entity';

/**
 * Cross-entity reference check: the row `id` of `entity` must exist in `organizationId`, otherwise 404.
 * Use for every foreign id coming from a request body (e.g. a site's customerId).
 */
export async function assertOwned<T extends TenantEntity>(
  manager: EntityManager, entity: EntityTarget<T>, id: unknown, organizationId: string, message?: string,
): Promise<T> {
  if (!isDecimalId(id)) throw appError('NOT_FOUND', message);
  const row = await manager.getRepository<TenantEntity>(entity as EntityTarget<TenantEntity>)
    .findOne({ where: { id, organizationId } as never });
  if (!row) throw appError('NOT_FOUND', message);
  return row as T;
}

/**
 * Base for tenant-scoped feature services. The tenant always comes from the verified `AuthUser`
 * (never from a body/query); every read/write below is scoped by it and audit fields are set automatically.
 */
@Injectable()
export abstract class TenantCrudService<E extends TenantEntity> {
  /** Vietnamese "not found" text, e.g. "Không tìm thấy khách hàng". */
  protected abstract readonly notFoundMessage: string;
  /** Vietnamese "duplicate" text for unique-index violations. */
  protected readonly duplicateMessage: string = 'Dữ liệu đã tồn tại';
  protected readonly alias: string = 'e';

  protected constructor(protected readonly repo: Repository<E>) {}

  /** Query builder pre-filtered to the caller's org (soft-deleted rows excluded by TypeORM). */
  protected scoped(u: Pick<AuthUser, 'organizationId'>): SelectQueryBuilder<E> {
    return this.repo.createQueryBuilder(this.alias).where(`${this.alias}.organization_id = :org`, { org: u.organizationId });
  }

  /** One row of the caller's org, or 404 (also for malformed ids and other tenants' rows). */
  protected async findOwned(u: Pick<AuthUser, 'organizationId'>, id: string): Promise<E> {
    if (!isDecimalId(id)) throw appError('NOT_FOUND', this.notFoundMessage);
    const row = await this.repo.findOne({ where: { id, organizationId: u.organizationId } as never });
    if (!row) throw appError('NOT_FOUND', this.notFoundMessage);
    return row;
  }

  /** 404 unless `id` of another tenant entity belongs to the caller's org. */
  protected assertOwned<T extends TenantEntity>(entity: EntityTarget<T>, id: unknown, u: Pick<AuthUser, 'organizationId'>, message?: string): Promise<T> {
    return assertOwned(this.repo.manager, entity, id, u.organizationId, message);
  }

  /** Paginated, whitelisted-sort list over a scoped query builder. */
  protected page(qb: SelectQueryBuilder<E>, q: PageQuery, opts: PageOptions) { return paginate(qb, q, opts); }

  /** Insert with organizationId/createdBy/updatedBy taken from the caller; duplicate key → 409. */
  protected async createOwned(u: AuthUser, data: DeepPartial<E>): Promise<E> {
    try {
      return await this.repo.save(this.repo.create({ ...data, organizationId: u.organizationId, createdBy: u.userId, updatedBy: u.userId } as DeepPartial<E>));
    } catch (e) { throw this.mapDup(e); }
  }

  /** Save a row loaded with findOwned after stamping updatedBy; duplicate key → 409. */
  protected async saveOwned(u: AuthUser, row: E): Promise<E> {
    row.updatedBy = u.userId;
    try { return await this.repo.save(row); } catch (e) { throw this.mapDup(e); }
  }

  /** Soft delete scoped to the org, recording who deleted it in updatedBy. */
  protected async softDeleteOwned(u: AuthUser, id: string): Promise<void> {
    const row = await this.findOwned(u, id);
    await this.repo.update({ id: row.id, organizationId: u.organizationId } as never, { updatedBy: u.userId } as never);
    await this.repo.softDelete({ id: row.id, organizationId: u.organizationId } as never);
  }

  protected mapDup(e: unknown): unknown {
    return isDupKey(e) ? new ConflictException(this.duplicateMessage) : e;
  }
}

