import { Column, Entity, Index } from 'typeorm';
import { TenantEntity } from '../../core/tenant.entity';

/** Editable survey / pain-point figures shown on /reports. Replace `mock` rows with real numbers via SQL or the seed; no code change. */
@Entity('impact_survey_items')
@Index('uq_impact_survey_org_key', ['organizationId', 'itemKey'], { unique: true })
export class ImpactSurveyItem extends TenantEntity {
  @Column({ type: 'varchar', length: 60 }) itemKey: string;
  @Column({ type: 'varchar', length: 200 }) label: string;
  @Column({ type: 'decimal', precision: 14, scale: 2 }) value: string;
  @Column({ type: 'varchar', length: 12 }) unit: string;
  @Column({ type: 'varchar', length: 10, default: 'mock' }) source: string;
  @Column({ type: 'int', nullable: true }) sampleSize: number | null;
  @Column({ type: 'smallint', default: 0 }) sortOrder: number;
}
