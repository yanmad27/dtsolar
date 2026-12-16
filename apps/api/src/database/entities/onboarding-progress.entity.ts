import { Column, Entity, Index } from 'typeorm';
import type { OnboardingItemKey, TourStatus } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';

/** Per-user onboarding state. The checklist is derived from real data; `doneAt` keeps the first-seen-done time (sticky). */
@Entity('onboarding_progress')
@Index('uq_onboarding_org_user', ['organizationId', 'userId'], { unique: true })
export class OnboardingProgress extends TenantEntity {
  @Column({ type: 'bigint' }) userId: string;
  @Column({ type: 'varchar', length: 12, default: 'pending' }) tourStatus: TourStatus;
  @Column({ type: 'smallint', default: 0 }) tourStep: number;
  @Column({ type: 'boolean', default: false }) checklistDismissed: boolean;
  @Column({ type: 'jsonb', nullable: true }) events: Record<string, string> | null;
  @Column({ type: 'jsonb', nullable: true }) doneAt: Partial<Record<OnboardingItemKey, string>> | null;
}
