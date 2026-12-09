import type { EntityManager, EntityTarget } from 'typeorm';
import { appError } from '../core/errors';
import { isDecimalId } from '../core/validators';
import type { TenantEntity } from '../core/tenant.entity';

/**
 * Parent row lock for parent/child writes: `SELECT … FOR UPDATE` scoped by organization_id, inside the caller's
 * transaction. Soft-deleted, foreign or malformed ids -> 404. Every write that creates/moves a child, and every delete
 * that checks for children, takes this lock on the parent first, so "parent deleted" and "child created" serialize.
 */
export async function lockOwned<T extends TenantEntity>(
  m: EntityManager, entity: EntityTarget<T>, id: unknown, organizationId: string, message: string,
): Promise<T> {
  if (!isDecimalId(id)) throw appError('NOT_FOUND', message);
  const row = await m.getRepository<TenantEntity>(entity as EntityTarget<TenantEntity>)
    .createQueryBuilder('p').setLock('pessimistic_write')
    .where('p.id = :id AND p.organization_id = :org', { id, org: organizationId }).getOne();
  if (!row) throw appError('NOT_FOUND', message);
  return row as T;
}
