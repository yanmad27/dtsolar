import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { CUSTOMER_ACTIVITY_LABELS, type CustomerActivityDto, type CustomerActivityListResponse } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { Clock } from '../../core/clock';
import { appError } from '../../core/errors';
import { envelope, resolvePage, type PageQuery } from '../../core/pagination';
import { isDecimalId } from '../../core/validators';
import { Customer } from '../../database/entities/customer.entity';
import { CustomerActivity } from '../../database/entities/customer-activity.entity';
import { Site } from '../../database/entities/site.entity';
import { lockOwned } from '../../database/lock-owned';
import { loadActors, type Actor } from '../sites/stage-history.service';
import type { CreateActivityDto, UpdateActivityDto } from './activities.dto';

const NO_CUSTOMER = 'Không tìm thấy khách hàng';
const NO_ACTIVITY = 'Không tìm thấy hoạt động';

export const toActivityDto = (a: CustomerActivity, actors: Map<string, Actor>): CustomerActivityDto => ({
  id: a.id, customerId: a.customerId, siteId: a.siteId, type: a.type, occurredAt: a.occurredAt.toISOString(), note: a.note, source: a.source,
  actor: a.createdBy ? actors.get(a.createdBy) ?? null : null, createdAt: a.createdAt.toISOString(), updatedAt: a.updatedAt.toISOString(),
});
export const activityTitle = (a: Pick<CustomerActivity, 'type'>): string => CUSTOMER_ACTIVITY_LABELS[a.type];

@Injectable()
export class ActivitiesService {
  constructor(private readonly ds: DataSource, private readonly clock: Clock) {}

  private async assertCustomer(m: EntityManager, u: AuthUser, customerId: string): Promise<void> {
    if (!isDecimalId(customerId) || !(await m.getRepository(Customer).exists({ where: { id: customerId, organizationId: u.organizationId } }))) throw appError('NOT_FOUND', NO_CUSTOMER);
  }

  /** The site must exist in the caller's org (else 404) and belong to THIS customer (else 400). */
  private async assertSite(m: EntityManager, u: AuthUser, customerId: string, siteId: string): Promise<void> {
    const site = isDecimalId(siteId) ? await m.getRepository(Site).findOne({ where: { id: siteId, organizationId: u.organizationId }, select: { id: true, customerId: true } }) : null;
    if (!site) throw appError('NOT_FOUND', 'Không tìm thấy công trình');
    if (site.customerId !== customerId) throw appError('VALIDATION', 'Công trình không thuộc khách hàng này');
  }

  async list(u: AuthUser, customerId: string, q: Pick<PageQuery, 'page' | 'pageSize'>): Promise<CustomerActivityListResponse> {
    await this.assertCustomer(this.ds.manager, u, customerId);
    const { page, pageSize } = resolvePage(q, 50);
    const [rows, total] = await this.ds.getRepository(CustomerActivity).findAndCount({
      where: { organizationId: u.organizationId, customerId }, order: { occurredAt: 'DESC', id: 'DESC' }, skip: (page - 1) * pageSize, take: pageSize,
    });
    const actors = await loadActors(this.ds.manager, u.organizationId, rows.map((r) => r.createdBy));
    return envelope(rows.map((r) => toActivityDto(r, actors)), total, page, pageSize);
  }

  async create(u: AuthUser, customerId: string, dto: CreateActivityDto): Promise<CustomerActivityDto> {
    const row = await this.ds.transaction(async (m) => {
      await lockOwned(m, Customer, customerId, u.organizationId, NO_CUSTOMER);
      if (dto.siteId) await this.assertSite(m, u, customerId, dto.siteId);
      return m.save(m.create(CustomerActivity, {
        organizationId: u.organizationId, createdBy: u.userId, updatedBy: u.userId, customerId, siteId: dto.siteId ?? null, type: dto.type,
        occurredAt: dto.occurredAt ? new Date(dto.occurredAt) : await this.clock.now(u.organizationId, m), note: dto.note ?? null, source: 'manual',
      }));
    });
    return toActivityDto(row, await loadActors(this.ds.manager, u.organizationId, [row.createdBy]));
  }

  async update(u: AuthUser, customerId: string, id: string, dto: UpdateActivityDto): Promise<CustomerActivityDto> {
    const row = await this.ds.transaction(async (m) => {
      await lockOwned(m, Customer, customerId, u.organizationId, NO_CUSTOMER);
      const a = isDecimalId(id) ? await m.getRepository(CustomerActivity).findOne({ where: { id, customerId, organizationId: u.organizationId } }) : null;
      if (!a) throw appError('NOT_FOUND', NO_ACTIVITY);
      if (dto.siteId) await this.assertSite(m, u, customerId, dto.siteId);
      if (dto.type) a.type = dto.type;
      if (dto.occurredAt) a.occurredAt = new Date(dto.occurredAt);
      if (dto.siteId !== undefined) a.siteId = dto.siteId;
      if (dto.note !== undefined) a.note = dto.note;
      a.updatedBy = u.userId;
      return m.save(a);
    });
    return toActivityDto(row, await loadActors(this.ds.manager, u.organizationId, [row.createdBy]));
  }

  async remove(u: AuthUser, customerId: string, id: string): Promise<void> {
    await this.ds.transaction(async (m) => {
      await lockOwned(m, Customer, customerId, u.organizationId, NO_CUSTOMER);
      const a = isDecimalId(id) ? await m.getRepository(CustomerActivity).findOne({ where: { id, customerId, organizationId: u.organizationId } }) : null;
      if (!a) throw appError('NOT_FOUND', NO_ACTIVITY);
      await m.update(CustomerActivity, { id: a.id, organizationId: u.organizationId }, { updatedBy: u.userId });
      await m.softDelete(CustomerActivity, { id: a.id, organizationId: u.organizationId });
    });
  }
}
