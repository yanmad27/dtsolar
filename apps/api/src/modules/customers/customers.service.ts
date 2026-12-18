import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository, type SelectQueryBuilder } from 'typeorm';
import { CUSTOMER_SORT_KEYS, CustomerPermission, type CustomerDetailDto, type CustomerDto, type CustomerKpi, type CustomerListResponse, type CustomerSortKey, type CustomerSummary } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { Clock } from '../../core/clock';
import { DemoSummariesService } from '../demo-summaries/demo-summaries.service';
import { appError } from '../../core/errors';
import { ph } from '../../core/sql';
import { isDecimalId } from '../../core/validators';
import { addDays, isValidDate, localDateOf, localDayStart } from '../telemetry/time';
import { ciLike, envelope, likeContains, resolvePage } from '../../core/pagination';
import { TenantCrudService } from '../../core/tenant-crud.service';
import { Customer } from '../../database/entities/customer.entity';
import { Site } from '../../database/entities/site.entity';
import { lockOwned } from '../../database/lock-owned';
import type { CreateCustomerDto, ListCustomersQuery, UpdateCustomerDto } from './customers.dto';

/** `sort=name:asc` (also `sort=name&order=desc`). Default `createdAt:desc`; unknown key or direction → 400. */
function parseSort(q: ListCustomersQuery): { key: CustomerSortKey; dir: 'asc' | 'desc' } {
  if (!q.sort) return { key: 'createdAt', dir: q.order ?? 'desc' };
  const [key, d, ...rest] = q.sort.split(':');
  const dir = d ?? q.order ?? 'asc';
  if (!(CUSTOMER_SORT_KEYS as readonly string[]).includes(key) || rest.length || (dir !== 'asc' && dir !== 'desc')) {
    throw appError('VALIDATION', 'Trường sắp xếp không hợp lệ');
  }
  return { key: key as CustomerSortKey, dir };
}

const DUP = 'Mã khách hàng đã tồn tại';

export interface SiteStats { siteCount: number; capacityMwp: number | null }
const NO_SITES: SiteStats = { siteCount: 0, capacityMwp: null };

export const toCustomerDto = (c: Customer, st: SiteStats = NO_SITES): CustomerDto => ({
  id: c.id, code: c.code, name: c.name, type: c.type, status: c.status,
  taxCode: c.taxCode, contactName: c.contactName, contactSalutation: c.contactSalutation, contactTitle: c.contactTitle, phone: c.phone, email: c.email,
  address: c.address, province: c.province, notes: c.notes,
  siteCount: st.siteCount, capacityMwp: st.capacityMwp,
  createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString(),
  ...(c.deletedAt ? { deletedAt: c.deletedAt.toISOString() } : {}), // only in the `deleted=true` listing
});

@Injectable()
export class CustomersService extends TenantCrudService<Customer> {
  protected readonly notFoundMessage = 'Không tìm thấy khách hàng';
  protected readonly duplicateMessage = DUP;
  protected readonly alias = 'c';

  constructor(@InjectRepository(Customer) repo: Repository<Customer>, private readonly clock: Clock, private readonly demo: DemoSummariesService) { super(repo); }

  async list(u: AuthUser, q: ListCustomersQuery): Promise<CustomerListResponse> {
    const { key, dir } = parseSort(q);
    const { page, pageSize } = resolvePage(q); // 1…100 (K3); the UI offers 10/20/50
    const org = u.organizationId;
    const onlyDeleted = q.deleted === 'true';
    if (onlyDeleted && !u.permissions.includes(CustomerPermission.WRITE)) throw appError('FORBIDDEN'); // restore is write-only, so is seeing the bin
    // Site stats joined as a derived table (drafts and deleted sites excluded); constrained to the caller's org here.
    const stats = '(SELECT customer_id, COUNT(*) AS n, SUM(capacity_kwp) AS kwp FROM sites '
      + "WHERE organization_id = :statsOrg AND status <> 'ban_nhap' AND deleted_at IS NULL GROUP BY customer_id)";
    const build = (qb: SelectQueryBuilder<Customer>) => {
      qb.leftJoin(stats, 'st', 'st.customer_id = c.id').setParameter('statsOrg', org);
      if (onlyDeleted) qb.withDeleted().andWhere('c.deleted_at IS NOT NULL');
      if (q.q) qb.andWhere(`(${['c.name', 'c.code', 'c.contact_name', 'c.phone'].map((c) => ciLike(c, ':like')).join(' OR ')})`, { like: likeContains(q.q) });
      if (q.status) qb.andWhere('c.status = :status', { status: q.status });
      if (q.type) qb.andWhere('c.type = :type', { type: q.type });
      if (q.province) qb.andWhere('c.province = :province', { province: q.province });
    };
    const sortExpr: Record<CustomerSortKey, string> = {
      name: 'c.name COLLATE "vi_icu"', type: 'c.type', province: 'c.province', createdAt: 'c.created_at', siteCount: 'COALESCE(st.n, 0)', capacity: 'COALESCE(st.kwp, 0)',
    };
    const total = await this.queryOwned(u, build).getCount();
    const ids = await this.queryOwned(u, (qb) => {
      build(qb);
      qb.select('c.id', 'id').orderBy(sortExpr[key], dir === 'desc' ? 'DESC' : 'ASC', dir === 'desc' ? 'NULLS LAST' : 'NULLS FIRST').addOrderBy('c.id', 'DESC').offset((page - 1) * pageSize).limit(pageSize);
    }).getRawMany<{ id: string }>();
    const order = ids.map((r) => String(r.id));
    const found = order.length ? await this.queryOwned(u, (qb) => { if (onlyDeleted) qb.withDeleted(); qb.andWhere('c.id IN (:...ids)', { ids: order }); }).getMany() : [];
    const byId = new Map(found.map((c) => [c.id, c]));
    const rows = order.map((i) => byId.get(i)).filter((c): c is Customer => !!c);
    return { ...envelope(await this.withStats(u, rows), total, page, pageSize), summary: await this.summary(u, q) };
  }

  /** Real site count / capacity (MWp) per customer, from non-deleted `sites` of the caller's org only. */
  private async siteStats(u: AuthUser, customerIds: string[]): Promise<Map<string, SiteStats>> {
    if (!customerIds.length) return new Map();
    const rows = await this.repo.manager.getRepository(Site).createQueryBuilder('s')
      .select('s.customer_id', 'customerId').addSelect('COUNT(*)', 'n').addSelect('ROUND(SUM(s.capacity_kwp) / 1000, 2)', 'mwp')
      .where("s.organization_id = :org AND s.customer_id IN (:...ids) AND s.status <> 'ban_nhap'", { org: u.organizationId, ids: customerIds }) // drafts are not counted
      .groupBy('s.customer_id').getRawMany<{ customerId: string; n: string; mwp: string | null }>();
    return new Map(rows.map((r) => [String(r.customerId), { siteCount: Number(r.n), capacityMwp: Number(r.mwp ?? 0) }]));
  }

  private async withStats(u: AuthUser, rows: Customer[]): Promise<CustomerDto[]> {
    const stats = await this.siteStats(u, rows.map((r) => r.id));
    return rows.map((r) => toCustomerDto(r, stats.get(r.id)));
  }

  private async one(u: AuthUser, c: Customer): Promise<CustomerDto> {
    return (await this.withStats(u, [c]))[0];
  }

  /**
   * KPI cards. current = customers that existed at as_of = min(window end, org now). previous = customers that existed
   * at the start of the 7 VN-day window ending today (created before it, not yet deleted). No status history exists, so
   * previous "active" approximates with the CURRENT status of those customers (later status changes are not reversed).
   */
  async summary(u: AuthUser, w: { from?: string; to?: string } = {}): Promise<CustomerSummary> {
    const now = await this.clock.snapshotNow(u.organizationId);
    if (!!w.from !== !!w.to) throw appError('VALIDATION', 'Cần cung cấp cả ngày bắt đầu và ngày kết thúc');
    const today = localDateOf(now);
    let since = localDayStart(addDays(today, -6));
    let until = localDayStart(addDays(today, 1));
    if (w.from && w.to) {
      const bound = (v: string): Date => {
        if (!isValidDate(v.slice(0, 10))) throw appError('VALIDATION', 'Ngày không hợp lệ');
        const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? localDayStart(v) : new Date(v);
        if (Number.isNaN(d.getTime())) throw appError('VALIDATION', 'Ngày không hợp lệ');
        return d;
      };
      since = bound(w.from); until = bound(w.to);
      if (until <= since) throw appError('VALIDATION', 'Khoảng thời gian không hợp lệ');
    }
    // snapshot instants: current = min(until - 1ms, now) (the exclusive end is never counted, org now itself is);
    // previous = rows created before min(since, now + 1ms) (capped at org now, so a future window gives delta 0)
    const asOf = new Date(Math.min(until.getTime() - 1, now.getTime()));
    const prevEnd = new Date(Math.min(since.getTime(), now.getTime() + 1));
    // R2: the authored "previous active" applies to the org's default W7 window only
    const authoredPrev = (await this.demo.isDefaultW7Window(u.organizationId, since, until))
      ? await this.demo.find<{ previous?: number }>(u.organizationId, 'customers', 'kpi.active.previous', 'org', 'W7') : null;
    // customers owning a live real vendor site count from that site's real creation, regardless of the demo-clock bound
    const cur = `(c.created_at < :until AND c.created_at <= :now AND (c.deleted_at IS NULL OR c.deleted_at > :asOf)) OR (:vend::boolean AND c.deleted_at IS NULL AND EXISTS (SELECT 1 FROM sites vs WHERE vs.organization_id = c.organization_id AND vs.customer_id = c.id AND vs.status <> 'ban_nhap' AND vs.telemetry_source = 'vendor' AND vs.deleted_at IS NULL AND vs.created_at <= now()))`;
    const prev = 'c.created_at < :prevEnd AND (c.deleted_at IS NULL OR c.deleted_at >= :prevEnd)';
    const inWin = 'c.deleted_at IS NULL AND c.created_at >= :since AND c.created_at < :until AND c.created_at <= :now';
    const isDn = "c.type = 'doanh_nghiep'";
    const isAct = "c.status = 'active'";
    const r = await this.queryOwned(u, (qb) => qb.withDeleted()
      .select(`SUM(((${cur}))::int)`, 'total').addSelect(`SUM(((${cur}) AND ${isDn})::int)`, 'enterprise').addSelect(`SUM(((${cur}) AND ${isAct})::int)`, 'active')
      .addSelect(`SUM((${prev})::int)`, 'pTotal').addSelect(`SUM((${prev} AND ${isDn})::int)`, 'pEnterprise').addSelect(`SUM((${prev} AND ${isAct})::int)`, 'pActive')
      .addSelect(`SUM((${inWin})::int)`, 'nTotal')
      .addSelect(`SUM((${inWin} AND ${isDn})::int)`, 'nEnterprise')
      .addSelect(`SUM((${inWin} AND ${isAct})::int)`, 'nActive')
      .setParameters({ asOf, now, prevEnd, since, until, vend: until.getTime() >= now.getTime() })).getRawOne<Record<string, string | null>>();
    const n = (k: string) => Number(r?.[k] ?? 0);
    const kpi = (c: string, p: string, authored?: number): CustomerKpi => {
      const current = n(c); const previous = authored ?? n(p); const delta = current - previous;
      return { current, previous, delta, deltaPct: previous > 0 ? Math.round((delta / previous) * 1000) / 10 : null, authored: authored !== undefined };
    };
    const prevActive = typeof authoredPrev?.previous === 'number' ? authoredPrev.previous : undefined;
    return {
      total: n('total'), enterprise: n('enterprise'), active: n('active'),
      newLast7Days: { total: n('nTotal'), enterprise: n('nEnterprise'), active: n('nActive') },
      kpis: { total: kpi('total', 'pTotal'), enterprise: kpi('enterprise', 'pEnterprise'), active: kpi('active', 'pActive', prevActive) },
    };
  }

  async count(organizationId: string): Promise<number> {
    return this.repo.count({ where: { organizationId } });
  }

  async get(u: AuthUser, id: string): Promise<CustomerDetailDto> {
    const c = await this.findOwned(u, id);
    const sites = await this.repo.manager.getRepository(Site).find({
      where: { organizationId: u.organizationId, customerId: c.id, status: Not('ban_nhap') }, order: { name: 'ASC', id: 'ASC' },
    });
    const items = sites.map((s) => ({ id: s.id, name: s.name, capacityKwp: Number(s.capacityKwp), connectorVendor: s.connectorVendor, status: s.status, lifecycleStage: s.lifecycleStage }));
    const st = (await this.siteStats(u, [c.id])).get(c.id); // exact DECIMAL sum in SQL, same as the list
    const dto = toCustomerDto(c, st);
    return { ...dto, sites: { total: items.length, capacityMwp: st?.capacityMwp ?? 0, items } };
  }

  /** KH-<max numeric suffix + 1>, soft-deleted rows included so a code is never reused; manual or hard-deleted codes cannot make the count drift into a collision. */
  private async nextCode(organizationId: string): Promise<string> {
    const [row] = await this.repo.query(
      `SELECT MAX(SUBSTRING(code FROM 4)::bigint) AS n FROM customers WHERE organization_id = ${ph(1)} AND code COLLATE "C" ~* '^KH-[0-9]{1,9}$'`, [organizationId]) as { n: string | number | null }[];
    return `KH-${String(Number(row?.n ?? 0) + 1).padStart(4, '0')}`;
  }

  async create(u: AuthUser, dto: CreateCustomerDto): Promise<CustomerDto> {
    for (let attempt = 0; ; attempt++) {
      const code = dto.code ?? await this.nextCode(u.organizationId);
      try {
        return toCustomerDto(await this.createOwned(u, { ...dto, code })); // a new customer has no sites yet
      } catch (e) {
        if (!(e instanceof ConflictException) || dto.code || attempt >= 5) throw e; // generated code collided: retry
      }
    }
  }

  async update(u: AuthUser, id: string, dto: UpdateCustomerDto): Promise<CustomerDto> {
    const { code, name, type, status, ...optional } = dto; // required columns: null/undefined means "unchanged"
    const patch: Partial<Customer> = { ...optional };
    if (code) patch.code = code;
    if (name) patch.name = name;
    if (type) patch.type = type;
    if (status) patch.status = status;
    return this.one(u, await this.updateOwned(u, id, patch));
  }

  /**
   * Inverse of `remove`: clears `deleted_at` of a soft-deleted customer of the caller's org (404 for missing, malformed or
   * other tenants' ids; 409 when it is not deleted). Only the customer row comes back: delete refuses while live sites
   * exist, so any sites under it were deleted on their own and stay deleted. The code stays reserved while deleted
   * (unique index covers soft-deleted rows), so restoring can never collide.
   */
  async restore(u: AuthUser, id: string): Promise<CustomerDto> {
    const row = await this.repo.manager.transaction(async (m) => {
      if (!isDecimalId(id)) throw appError('NOT_FOUND', this.notFoundMessage);
      const c = await m.getRepository(Customer).createQueryBuilder('p').withDeleted().setLock('pessimistic_write')
        .where('p.id = :id AND p.organization_id = :org', { id, org: u.organizationId }).getOne();
      if (!c) throw appError('NOT_FOUND', this.notFoundMessage);
      if (!c.deletedAt) throw appError('CONFLICT', 'Khách hàng chưa bị xóa');
      await m.restore(Customer, { id: c.id, organizationId: u.organizationId });
      await m.update(Customer, { id: c.id, organizationId: u.organizationId }, { updatedBy: u.userId });
      return m.getRepository(Customer).findOneByOrFail({ id: c.id, organizationId: u.organizationId });
    });
    return this.one(u, row);
  }

  async remove(u: AuthUser, id: string): Promise<void> {
    // Lock the customer row first: a concurrent site create/reassign takes the same lock, so after we hold it the
    // site count below is final and no live site can appear under a deleted customer.
    await this.repo.manager.transaction(async (m) => {
      const c = await lockOwned(m, Customer, id, u.organizationId, this.notFoundMessage);
      const sites = await m.getRepository(Site).count({ where: { organizationId: u.organizationId, customerId: c.id } });
      if (sites > 0) throw appError('CONFLICT', 'Khách hàng còn công trình đang hoạt động');
      await m.update(Customer, { id: c.id, organizationId: u.organizationId }, { updatedBy: u.userId });
      await m.softDelete(Customer, { id: c.id, organizationId: u.organizationId });
    });
  }
}
