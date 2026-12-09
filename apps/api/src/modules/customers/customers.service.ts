import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { CustomerDto, CustomerListResponse } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { Clock } from '../../core/clock';
import { appError } from '../../core/errors';
import { addDays, localDateOf, localDayStart } from '../telemetry/time';
import { envelope, likeContains } from '../../core/pagination';
import { TenantCrudService } from '../../core/tenant-crud.service';
import { Customer } from '../../database/entities/customer.entity';
import { Site } from '../../database/entities/site.entity';
import { lockOwned } from '../../database/lock-owned';
import type { CreateCustomerDto, ListCustomersQuery, UpdateCustomerDto } from './customers.dto';

const DUP = 'Mã khách hàng đã tồn tại';

export interface SiteStats { siteCount: number; capacityMwp: number | null }
const NO_SITES: SiteStats = { siteCount: 0, capacityMwp: null };

export const toCustomerDto = (c: Customer, st: SiteStats = NO_SITES): CustomerDto => ({
  id: c.id, code: c.code, name: c.name, type: c.type, status: c.status,
  taxCode: c.taxCode, contactName: c.contactName, contactSalutation: c.contactSalutation, contactTitle: c.contactTitle, phone: c.phone, email: c.email,
  address: c.address, province: c.province, notes: c.notes,
  siteCount: st.siteCount, capacityMwp: st.capacityMwp,
  createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString(),
});

@Injectable()
export class CustomersService extends TenantCrudService<Customer> {
  protected readonly notFoundMessage = 'Không tìm thấy khách hàng';
  protected readonly duplicateMessage = DUP;
  protected readonly alias = 'c';

  constructor(@InjectRepository(Customer) repo: Repository<Customer>, private readonly clock: Clock) { super(repo); }

  async list(u: AuthUser, q: ListCustomersQuery): Promise<CustomerListResponse> {
    const { rows, total, page, pageSize } = await this.queryOwned(u, (qb) => {
      if (q.q) qb.andWhere('(c.name LIKE :like OR c.code LIKE :like OR c.phone LIKE :like)', { like: likeContains(q.q) });
      if (q.status) qb.andWhere('c.status = :status', { status: q.status });
      if (q.type) qb.andWhere('c.type = :type', { type: q.type });
      if (q.province) qb.andWhere('c.province = :province', { province: q.province });
    }).getPage(q, { sortable: { name: 'c.name' }, defaultSort: 'name' });
    return { ...envelope(await this.withStats(u, rows), total, page, pageSize), summary: await this.summary(u) };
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

  async summary(u: AuthUser): Promise<CustomerListResponse['summary']> {
    // the 7 Vietnam days ending today on the org clock: [00:00 UTC+7 six days ago, next VN midnight)
    const today = localDateOf(await this.clock.now(u.organizationId));
    const since = localDayStart(addDays(today, -6));
    const until = localDayStart(addDays(today, 1));
    const r = await this.queryOwned(u, (qb) => qb
      .select('COUNT(*)', 'total')
      .addSelect("SUM(c.type = 'doanh_nghiep')", 'enterprise')
      .addSelect("SUM(c.status = 'active')", 'active')
      .addSelect('SUM(c.created_at >= :since AND c.created_at < :until)', 'nTotal')
      .addSelect("SUM(c.created_at >= :since AND c.created_at < :until AND c.type = 'doanh_nghiep')", 'nEnterprise')
      .addSelect("SUM(c.created_at >= :since AND c.created_at < :until AND c.status = 'active')", 'nActive')
      .setParameter('since', since).setParameter('until', until)).getRawOne<Record<string, string | null>>();
    const n = (k: string) => Number(r?.[k] ?? 0);
    return { total: n('total'), enterprise: n('enterprise'), active: n('active'), newLast7Days: { total: n('nTotal'), enterprise: n('nEnterprise'), active: n('nActive') } };
  }

  async count(organizationId: string): Promise<number> {
    return this.repo.count({ where: { organizationId } });
  }

  async get(u: AuthUser, id: string): Promise<CustomerDto> {
    return this.one(u, await this.findOwned(u, id));
  }

  /** KH-0001, KH-0002, … (includes soft-deleted rows so a code is never reused). */
  private async nextCode(organizationId: string): Promise<string> {
    const n = await this.repo.count({ where: { organizationId }, withDeleted: true });
    return `KH-${String(n + 1).padStart(4, '0')}`;
  }

  async create(u: AuthUser, dto: CreateCustomerDto): Promise<CustomerDto> {
    for (let attempt = 0; ; attempt++) {
      const code = dto.code ?? (await this.nextCode(u.organizationId)) + (attempt ? `-${attempt}` : '');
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
