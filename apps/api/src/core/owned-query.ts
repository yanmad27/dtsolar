import { randomBytes } from 'node:crypto';
import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { paginate, type PageOptions, type PageQuery } from './pagination';

/**
 * Tenant-bound read query. The caller only describes conditions/joins/order inside `build`; the org boundary is
 * applied here, by core, at EXECUTION time and after `build` returned, on a clone core owns:
 *   WHERE (<all caller wheres, any form>) AND <alias>.organization_id = :__tenant_<random>
 * Whatever the caller later does with the builder, clones or parameters cannot widen it: the parameter name is
 * unknown to the caller and set last. Relies on TypeORM 0.3.x `expressionMap` (pinned by owned-query tests).
 * Joins are NOT tenant-filtered: any joined tenant table must be constrained in the join condition.
 */
export class OwnedQuery<E extends ObjectLiteral> {
  constructor(
    private readonly qb: SelectQueryBuilder<E>,
    private readonly alias: string,
    private readonly organizationId: string,
  ) {}

  /** The tenant-bound builder (fresh clone each call). Internal to core executors below. */
  private bound(): SelectQueryBuilder<E> {
    const q = this.qb.clone();
    const em = q.expressionMap;
    const froms = em.aliases.filter((a) => a.type === 'from');
    if (em.queryType !== 'select') throw new Error('queryOwned: only SELECT queries are allowed');
    if (froms.length !== 1 || em.mainAlias?.name !== this.alias || froms[0].name !== this.alias
      || em.mainAlias.target !== this.qb.expressionMap.mainAlias?.target) {
      throw new Error('queryOwned: the main alias/target must not change');
    }
    const param = `__tenant_${randomBytes(8).toString('hex')}`;
    const user = em.wheres;
    em.wheres = [
      ...(user.length ? [{ type: 'simple' as const, condition: { operator: 'brackets' as const, condition: user } }] : []),
      { type: user.length ? ('and' as const) : ('simple' as const), condition: `${this.alias}.organization_id = :${param}` },
    ];
    q.setParameter(param, this.organizationId);
    return q;
  }

  async getMany() { return this.bound().getMany(); }
  async getOne() { return this.bound().getOne(); }
  async getCount() { return this.bound().getCount(); }
  async getManyAndCount() { return this.bound().getManyAndCount(); }
  async getRawOne<T = Record<string, unknown>>() { return this.bound().getRawOne<T>(); }
  async getRawMany<T = Record<string, unknown>>() { return this.bound().getRawMany<T>(); }
  /** Whitelisted-sort page (see core/pagination). */
  async getPage(q: PageQuery, opts: PageOptions) { return paginate(this.bound(), q, opts); }
  /** The SQL that would run (for tests/diagnostics). */
  getQueryAndParameters(): [string, unknown[]] { return this.bound().getQueryAndParameters(); }
}
