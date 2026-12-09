import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, type SelectQueryBuilder } from 'typeorm';
import type { CustomerDto, CustomerListResponse } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { Customer } from '../../database/entities/customer.entity';
import type { CreateCustomerDto, ListCustomersQuery, UpdateCustomerDto } from './customers.dto';

const DUP = 'Mã khách hàng đã tồn tại';
const notFound = () => new NotFoundException('Không tìm thấy khách hàng');
const escLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export const toCustomerDto = (c: Customer): CustomerDto => ({
  id: c.id, code: c.code, name: c.name, type: c.type, status: c.status,
  taxCode: c.taxCode, contactName: c.contactName, contactTitle: c.contactTitle, phone: c.phone, email: c.email,
  address: c.address, province: c.province, notes: c.notes,
  siteCount: 0, capacityMwp: null, // D3 fills these from sites
  createdAt: c.createdAt.toISOString(), updatedAt: c.updatedAt.toISOString(),
});

const isDupKey = (e: unknown) => (e as { code?: string })?.code === 'ER_DUP_ENTRY';

@Injectable()
export class CustomersService {
  constructor(@InjectRepository(Customer) private readonly repo: Repository<Customer>) {}

  /** Every query is scoped by the JWT org; soft-deleted rows are excluded by TypeORM. */
  private scoped(u: AuthUser): SelectQueryBuilder<Customer> {
    return this.repo.createQueryBuilder('c').where('c.organization_id = :org', { org: u.organizationId });
  }

  async list(u: AuthUser, q: ListCustomersQuery): Promise<CustomerListResponse> {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 10;
    const qb = this.scoped(u);
    if (q.q) {
      qb.andWhere('(c.name LIKE :like OR c.code LIKE :like OR c.phone LIKE :like)', { like: `%${escLike(q.q)}%` });
    }
    if (q.status) qb.andWhere('c.status = :status', { status: q.status });
    if (q.type) qb.andWhere('c.type = :type', { type: q.type });
    if (q.province) qb.andWhere('c.province = :province', { province: q.province });
    const [rows, total] = await qb.orderBy('c.name', 'ASC').addOrderBy('c.id', 'ASC').skip((page - 1) * pageSize).take(pageSize).getManyAndCount();
    return { items: rows.map(toCustomerDto), total, page, pageSize, summary: await this.summary(u) };
  }

  async summary(u: AuthUser): Promise<CustomerListResponse['summary']> {
    const since = new Date(Date.now() - 7 * 86_400_000);
    const r = await this.scoped(u)
      .select('COUNT(*)', 'total')
      .addSelect("SUM(c.type = 'doanh_nghiep')", 'enterprise')
      .addSelect("SUM(c.status = 'active')", 'active')
      .addSelect('SUM(c.created_at >= :since)', 'nTotal')
      .addSelect("SUM(c.created_at >= :since AND c.type = 'doanh_nghiep')", 'nEnterprise')
      .addSelect("SUM(c.created_at >= :since AND c.status = 'active')", 'nActive')
      .setParameter('since', since)
      .getRawOne<Record<string, string | null>>();
    const n = (k: string) => Number(r?.[k] ?? 0);
    return { total: n('total'), enterprise: n('enterprise'), active: n('active'), newLast7Days: { total: n('nTotal'), enterprise: n('nEnterprise'), active: n('nActive') } };
  }

  async count(organizationId: string): Promise<number> {
    return this.repo.count({ where: { organizationId } });
  }

  private async find(u: AuthUser, id: string): Promise<Customer> {
    if (!/^\d{1,20}$/.test(id)) throw notFound();
    const c = await this.repo.findOne({ where: { id, organizationId: u.organizationId } });
    if (!c) throw notFound();
    return c;
  }

  async get(u: AuthUser, id: string): Promise<CustomerDto> {
    return toCustomerDto(await this.find(u, id));
  }

  /** KH-0001, KH-0002, … (includes soft-deleted rows so a code is never reused). */
  private async nextCode(organizationId: string): Promise<string> {
    const n = await this.repo.count({ where: { organizationId }, withDeleted: true });
    return `KH-${String(n + 1).padStart(4, '0')}`;
  }

  async create(u: AuthUser, dto: CreateCustomerDto): Promise<CustomerDto> {
    const base = { ...dto, organizationId: u.organizationId, createdBy: u.userId, updatedBy: u.userId };
    for (let attempt = 0; ; attempt++) {
      const code = dto.code ?? (await this.nextCode(u.organizationId)) + (attempt ? `-${attempt}` : '');
      try {
        return toCustomerDto(await this.repo.save(this.repo.create({ ...base, code })));
      } catch (e) {
        if (!isDupKey(e)) throw e;
        if (dto.code || attempt >= 5) throw new ConflictException(DUP);
      }
    }
  }

  async update(u: AuthUser, id: string, dto: UpdateCustomerDto): Promise<CustomerDto> {
    const c = await this.find(u, id);
    const { code, name, type, status, ...optional } = dto; // required columns: null/undefined means "unchanged"
    Object.assign(c, optional, { updatedBy: u.userId });
    if (code) c.code = code;
    if (name) c.name = name;
    if (type) c.type = type;
    if (status) c.status = status;
    try {
      return toCustomerDto(await this.repo.save(c));
    } catch (e) {
      if (isDupKey(e)) throw new ConflictException(DUP);
      throw e;
    }
  }

  async remove(u: AuthUser, id: string): Promise<void> {
    const c = await this.find(u, id);
    await this.repo.update(c.id, { updatedBy: u.userId });
    await this.repo.softDelete({ id: c.id, organizationId: u.organizationId });
  }
}
