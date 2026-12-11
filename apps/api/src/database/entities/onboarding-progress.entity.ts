import { Column, Entity, Index } from 'typeorm';
import type { OnboardingItemKey, TourStatus } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';

/** Per-user onboarding state. The checklist is derived from real data; `doneAt` keeps the first-seen-done time (sticky). */
@Entity('onboarding_progress')
@Index('uq_onboarding_org_user', ['organizationId', 'userId'], { unique: true })
export class OnboardingProgress extends TenantEntity {
  @Column({ type: 'bigint', unsigned: true }) userId: string;
  @Column({ type: 'varchar', length: 12, default: 'pending' }) tourStatus: TourStatus;
  @Column({ type: 'smallint', default: 0 }) tourStep: number;
  @Column({ type: 'tinyint', width: 1, default: 0, transformer: { to: (v: boolean) => (v ? 1 : 0), from: (v: number) => !!v } }) checklistDismissed: boolean;
  @Column({ type: 'json', nullable: true }) events: Record<string, string> | null;
  @Column({ type: 'json', nullable: true }) doneAt: Partial<Record<OnboardingItemKey, string>> | null;
}
