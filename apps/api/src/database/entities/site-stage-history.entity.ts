import { Column, Entity, Index } from 'typeorm';
import type { SiteLifecycleStage, StageHistorySource } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';

/** One lifecycle-stage change of a site. Ordered by `(entered_at, id)`. `created_by` is the acting user. */
@Entity('site_stage_history')
@Index('idx_stage_history_org_site_entered', ['organizationId', 'siteId', 'enteredAt'])
export class SiteStageHistory extends TenantEntity {
  @Column({ type: 'bigint', unsigned: true }) siteId: string;
  @Column({ type: 'varchar', length: 20, nullable: true }) fromStage: SiteLifecycleStage | null;
  @Column({ type: 'varchar', length: 20 }) toStage: SiteLifecycleStage;
  @Column({ type: 'datetime', precision: 3 }) enteredAt: Date;
  @Column({ type: 'varchar', length: 500, nullable: true }) note: string | null;
  @Column({ type: 'varchar', length: 10, default: 'manual' }) source: StageHistorySource;
}
