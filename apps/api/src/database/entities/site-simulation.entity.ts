import { Column, Entity, Index } from 'typeorm';
import type { SimulationProfile } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';

/**
 * Per-site simulation scenario. `output_drop`: on `anchor_date` and the day before, ONE inverter produces
 * `drop_percent` % less than its stored trailing 7-day average for the same slots (docs/api-contract.md).
 */
@Entity('site_simulations')
@Index('uq_site_simulations_site', ['siteId'], { unique: true })
@Index('idx_site_simulations_org', ['organizationId'])
export class SiteSimulation extends TenantEntity {
  @Column({ type: 'bigint', unsigned: true }) siteId: string;
  @Column({ type: 'varchar', length: 20, default: 'output_drop' }) profile: SimulationProfile;
  @Column({ type: 'date', nullable: true }) anchorDate: string | null;
  @Column({ type: 'decimal', precision: 5, scale: 2, default: 18 }) dropPercent: string;
  /** Real (system) time of the last accepted simulate request: per-site cooldown. */
  @Column({ type: 'datetime', precision: 3, nullable: true }) lastSimulateAt: Date | null;
}
