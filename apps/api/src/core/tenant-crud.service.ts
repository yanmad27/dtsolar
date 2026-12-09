import { ConflictException, Injectable } from '@nestjs/common';
import type { DeepPartial, EntityManager, EntityTarget, ObjectLiteral, Repository, SelectQueryBuilder } from 'typeorm';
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

const PROTECTED = ['id', 'organizationId', 'organization', 'createdBy', 'updatedBy', 'createdAt', 'updatedAt', 'deletedAt'];
const stripProtected = (o: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !PROTECTED.includes(k)));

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

  /**
   * Query builder pre-filtered to the caller's org (soft-deleted rows excluded by TypeORM).
   * The org predicate cannot be widened: `.where()` / `.orWhere()` throw on the returned builder — add conditions with
   * `.andWhere()` only; string conditions are auto-parenthesised, so an OR inside one stays within the org filter.
   */
  protected scoped(u: Pick<AuthUser, 'organizationId'>): SelectQueryBuilder<E> {
    const qb = this.repo.createQueryBuilder(this.alias).where(`${this.alias}.organization_id = :org`, { org: u.organizationId });
    const forbid = (name: string) => () => { throw new Error(`scoped() query: ${name}() would replace/widen the tenant filter; use andWhere()`); };
    qb.where = forbid('where') as never;
    qb.orWhere = forbid('orWhere') as never;
    // Raw strings are parenthesised so a top-level OR inside them cannot escape the org predicate.
    const and = qb.andWhere.bind(qb);
    qb.andWhere = ((w: unknown, p?: ObjectLiteral) => and(typeof w === 'string' ? `(${w})` : (w as never), p)) as never;
    return qb;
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

  /**
   * Insert-only. Server-controlled columns (id, organizationId, tenant relation, audit, timestamps) are stripped from
   * `data` and set from the caller, so a forwarded id can never upsert over (or steal) another tenant's row.
   */
  protected async createOwned(u: AuthUser, data: DeepPartial<E>): Promise<E> {
    const safe = stripProtected(data as Record<string, unknown>);
    try {
      return await this.repo.save(this.repo.create({ ...safe, organizationId: u.organizationId, createdBy: u.userId, updatedBy: u.userId } as DeepPartial<E>));
    } catch (e) { throw this.mapDup(e); }
  }

  /**
   * Update by id within the caller's org (404 otherwise). Only non-protected fields of `patch` are applied;
   * id/organizationId/audit/timestamps can never change. Returns the saved row.
   */
  protected async updateOwned(u: AuthUser, id: string, patch: DeepPartial<E>): Promise<E> {
    const row = await this.findOwned(u, id);
    Object.assign(row, stripProtected(patch as Record<string, unknown>));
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

