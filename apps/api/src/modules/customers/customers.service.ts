import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { CustomerDto, CustomerListResponse } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { envelope, likeContains } from '../../core/pagination';
import { TenantCrudService } from '../../core/tenant-crud.service';
import { Customer } from '../../database/entities/customer.entity';
import type { CreateCustomerDto, ListCustomersQuery, UpdateCustomerDto } from './customers.dto';

const DUP = 'Mã khách hàng đã tồn tại';

export const toCustomerDto = (c: Customer): CustomerDto => ({
  id: c.id, code: c.code, name: c.name, type: c.type, status: c.status,
  taxCode: c.taxCode, contactName: c.contactName, contactTitle: c.contactTitle, phone: c.phone, email: c.email,
  address: c.address, province: c.province, notes: c.notes,
  siteCount: 0, capacityMwp: null, // D3 fills these from sites
  createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString(),
});

@Injectable()
export class CustomersService extends TenantCrudService<Customer> {
  protected readonly notFoundMessage = 'Không tìm thấy khách hàng';
  protected readonly duplicateMessage = DUP;
  protected readonly alias = 'c';

  constructor(@InjectRepository(Customer) repo: Repository<Customer>) { super(repo); }

  async list(u: AuthUser, q: ListCustomersQuery): Promise<CustomerListResponse> {
    const { rows, total, page, pageSize } = await this.queryOwned(u, (qb) => {
      if (q.q) qb.andWhere('(c.name LIKE :like OR c.code LIKE :like OR c.phone LIKE :like)', { like: likeContains(q.q) });
      if (q.status) qb.andWhere('c.status = :status', { status: q.status });
      if (q.type) qb.andWhere('c.type = :type', { type: q.type });
      if (q.province) qb.andWhere('c.province = :province', { province: q.province });
    }).getPage(q, { sortable: { name: 'c.name' }, defaultSort: 'name' });
    return { ...envelope(rows.map(toCustomerDto), total, page, pageSize), summary: await this.summary(u) };
  }

  async summary(u: AuthUser): Promise<CustomerListResponse['summary']> {
    const since = new Date(Date.now() - 7 * 86_400_000);
    const r = await this.queryOwned(u, (qb) => qb
      .select('COUNT(*)', 'total')
      .addSelect("SUM(c.type = 'doanh_nghiep')", 'enterprise')
      .addSelect("SUM(c.status = 'active')", 'active')
      .addSelect('SUM(c.created_at >= :since)', 'nTotal')
      .addSelect("SUM(c.created_at >= :since AND c.type = 'doanh_nghiep')", 'nEnterprise')
      .addSelect("SUM(c.created_at >= :since AND c.status = 'active')", 'nActive')
      .setParameter('since', since)).getRawOne<Record<string, string | null>>();
    const n = (k: string) => Number(r?.[k] ?? 0);
    return { total: n('total'), enterprise: n('enterprise'), active: n('active'), newLast7Days: { total: n('nTotal'), enterprise: n('nEnterprise'), active: n('nActive') } };
  }

  async count(organizationId: string): Promise<number> {
    return this.repo.count({ where: { organizationId } });
  }

  async get(u: AuthUser, id: string): Promise<CustomerDto> {
    return toCustomerDto(await this.findOwned(u, id));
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
        return toCustomerDto(await this.createOwned(u, { ...dto, code }));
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
    return toCustomerDto(await this.updateOwned(u, id, patch));
  }

  async remove(u: AuthUser, id: string): Promise<void> {
    await this.softDeleteOwned(u, id);
  }
}
