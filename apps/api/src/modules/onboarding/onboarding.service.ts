import { Injectable } from '@nestjs/common';
import { DataSource, type Repository } from 'typeorm';
import { ONBOARDING_ITEMS, OnboardingItemKey, type OnboardingDto, type OnboardingEvent } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { AlertAnalysis } from '../../database/entities/alert-analysis.entity';
import { Customer } from '../../database/entities/customer.entity';
import { Device } from '../../database/entities/device.entity';
import { OnboardingProgress } from '../../database/entities/onboarding-progress.entity';
import { Site } from '../../database/entities/site.entity';
import { Ticket } from '../../database/entities/ticket.entity';
import type { UpdateOnboardingDto } from './onboarding.dto';

const ITEM_KEYS = Object.values(OnboardingItemKey);
const DUP_ENTRY = 'ER_DUP_ENTRY';

@Injectable()
export class OnboardingService {
  private readonly progress: Repository<OnboardingProgress>;
  constructor(private readonly ds: DataSource) { this.progress = ds.getRepository(OnboardingProgress); }

  async get(u: AuthUser): Promise<OnboardingDto> { return this.toDto(u, await this.row(u)); }

  async update(u: AuthUser, dto: UpdateOnboardingDto): Promise<OnboardingDto> {
    const row = await this.row(u);
    if (dto.reset) { row.tourStatus = 'pending'; row.tourStep = 0; row.checklistDismissed = false; }
    if (dto.tour) { row.tourStatus = dto.tour.status; if (dto.tour.step !== undefined) row.tourStep = dto.tour.step; else if (dto.tour.status === 'pending') row.tourStep = 0; }
    if (dto.checklistDismissed !== undefined) row.checklistDismissed = dto.checklistDismissed;
    row.updatedBy = u.userId;
    return this.toDto(u, await this.progress.save(row));
  }

  /** First occurrence wins, repeats are no-ops. */
  async recordEvent(u: AuthUser, event: OnboardingEvent): Promise<void> {
    const row = await this.row(u);
    if (row.events?.[event]) return;
    row.events = { ...(row.events ?? {}), [event]: new Date().toISOString() };
    row.updatedBy = u.userId;
    await this.progress.save(row);
  }

  /** Lazily creates the per-user row; the unique (org, user) index makes a concurrent first call safe. */
  private async row(u: AuthUser): Promise<OnboardingProgress> {
    const where = { organizationId: u.organizationId, userId: u.userId };
    const found = await this.progress.findOne({ where });
    if (found) return found;
    try {
      return await this.progress.save(this.progress.create({ ...where, tourStatus: 'pending', tourStep: 0, checklistDismissed: false, events: null, doneAt: null, createdBy: u.userId, updatedBy: u.userId }));
    } catch (e) {
      if ((e as { code?: string }).code !== DUP_ENTRY) throw e;
      return this.progress.findOneOrFail({ where });
    }
  }

  /** Org-scoped, soft-delete-aware facts. Only evaluated for items the role can do. */
  private async derive(u: AuthUser, row: OnboardingProgress, key: OnboardingItemKey): Promise<boolean> {
    const organizationId = u.organizationId;
    switch (key) {
      case OnboardingItemKey.CREATE_CUSTOMER: return this.ds.getRepository(Customer).exist({ where: { organizationId } });
      case OnboardingItemKey.CREATE_TICKET: return this.ds.getRepository(Ticket).exist({ where: { organizationId } });
      case OnboardingItemKey.TRY_AI_ANALYSIS: return this.ds.getRepository(AlertAnalysis).exist({ where: { organizationId } });
      case OnboardingItemKey.VIEW_MONITORING: return !!row.events?.monitoring_viewed;
      case OnboardingItemKey.ADD_SITE: {
        // a site with a vendor connector and at least one device (inverter), both alive
        const hit = await this.ds.getRepository(Site).createQueryBuilder('s')
          .innerJoin(Device, 'd', 'd.organization_id = s.organization_id AND d.site_id = s.id AND d.deleted_at IS NULL')
          .where('s.organization_id = :organizationId AND s.connector_vendor IS NOT NULL', { organizationId })
          .select('s.id').limit(1).getRawOne();
        return !!hit;
      }
    }
  }

  private async toDto(u: AuthUser, row: OnboardingProgress): Promise<OnboardingDto> {
    const perms = new Set(u.permissions);
    const keys = ITEM_KEYS.filter((k) => { const r = ONBOARDING_ITEMS[k].requires; return !r || perms.has(r); });
    const sticky = { ...(row.doneAt ?? {}) };
    const now = new Date().toISOString();
    let changed = false;
    const items = await Promise.all(keys.map(async (key) => {
      if (!sticky[key] && (await this.derive(u, row, key))) { sticky[key] = now; changed = true; }
      return { key, done: !!sticky[key], doneAt: sticky[key] ?? null };
    }));
    if (changed) {
      // merge-only write: a concurrent request must not drop a stamp already stored
      const fresh = await this.progress.findOne({ where: { id: row.id } });
      row.doneAt = { ...(fresh?.doneAt ?? {}), ...sticky, ...(fresh?.doneAt ?? {}) };
      await this.progress.update({ id: row.id, organizationId: u.organizationId }, { doneAt: row.doneAt });
      items.forEach((it) => { it.doneAt = row.doneAt?.[it.key] ?? it.doneAt; });
    }
    const active = row.tourStatus === 'pending' || row.tourStatus === 'in_progress';
    return {
      tour: { status: row.tourStatus, step: row.tourStep, shouldAutoStart: active && !u.isDemo },
      checklist: { dismissed: row.checklistDismissed, done: items.filter((i) => i.done).length, total: items.length, items },
    };
  }
}
