import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { SiteStageHistoryDto } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { appError } from '../../core/errors';
import { Customer } from '../../database/entities/customer.entity';
import { Site } from '../../database/entities/site.entity';
import { lockOwned } from '../../database/lock-owned';
import { loadActors, StageHistoryService, toStageHistoryDto } from '../sites/stage-history.service';
import type { BulkStageTransitionDto } from './stage-bulk.dto';

@Injectable()
export class StageBulkService {
  constructor(private readonly ds: DataSource, private readonly stages: StageHistoryService) {}

  /**
   * One transaction: customer + all sites locked (sites in ascending id order), then every site goes through the single-site transition core.
   * Every site must belong to the customer and org (404). Drafts → 400. Any site already in `toStage` or with a latest history entry later than
   * `enteredAt` rejects the WHOLE batch with 409 whose `details` list those site ids.
   */
  async transition(u: AuthUser, customerId: string, dto: BulkStageTransitionDto): Promise<SiteStageHistoryDto[]> {
    this.stages.assertActivityAllowed(u, dto.logActivity);
    const at = dto.enteredAt ? new Date(dto.enteredAt) : null;
    if (at && Number.isNaN(at.getTime())) throw appError('VALIDATION', 'Thời điểm không hợp lệ');
    const rows = await this.ds.transaction(async (m) => {
      await lockOwned(m, Customer, customerId, u.organizationId, 'Không tìm thấy khách hàng');
      const sites = await m.getRepository(Site).createQueryBuilder('s').setLock('pessimistic_write')
        .where('s.organization_id = :org AND s.customer_id = :cid AND s.id IN (:...ids)', { org: u.organizationId, cid: customerId, ids: dto.siteIds })
        .orderBy('s.id', 'ASC').getMany();
      if (sites.length !== dto.siteIds.length) throw appError('NOT_FOUND', 'Không tìm thấy công trình');
      if (sites.some((s) => s.status === 'ban_nhap')) throw appError('VALIDATION', 'Không thể chuyển giai đoạn cho công trình bản nháp');
      const bad: string[] = [];
      for (const s of sites) {
        const latest = at ? await this.stages.latestEntered(m, u.organizationId, s.id) : null;
        if (s.lifecycleStage === dto.toStage || (at && latest && at.getTime() < latest.getTime())) bad.push(s.id);
      }
      if (bad.length) throw new ConflictException({ message: bad.map((id) => `${id}: Công trình đã ở giai đoạn này hoặc thời điểm sớm hơn lần chuyển gần nhất`) });
      const out = [];
      for (const s of sites) out.push(await this.stages.applyTransition(m, u, s, dto.toStage, at, dto.note ?? null, dto.logActivity));
      return out;
    });
    const actors = await loadActors(this.ds.manager, u.organizationId, rows.map((r) => r.createdBy));
    return rows.map((r) => toStageHistoryDto(r, actors));
  }
}
