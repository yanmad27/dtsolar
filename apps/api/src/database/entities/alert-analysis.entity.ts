import { Column, Entity, Index } from 'typeorm';
import type { CauseCode, DataCoverage, EvidenceItem, Recommendation, AnalysisWindow } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';

/** One immutable analysis version of an alert (a re-run inserts version + 1; old rows stay). D6 tickets reference `id`. */
@Entity('alert_analyses')
@Index('uq_alert_analyses_alert_version', ['organizationId', 'alertId', 'version'], { unique: true })
@Index('idx_alert_analyses_org_alert', ['organizationId', 'alertId'])
export class AlertAnalysis extends TenantEntity {
  @Column({ type: 'bigint' }) alertId: string;
  @Column({ type: 'int' }) version: number;
  @Column({ type: 'varchar', length: 40 }) causeCode: CauseCode;
  @Column({ type: 'varchar', length: 200 }) cause: string;
  /** 0-1 */
  @Column({ type: 'decimal', precision: 4, scale: 3 }) confidence: string;
  @Column({ type: 'jsonb' }) evidence: EvidenceItem[];
  @Column({ type: 'text' }) explanation: string;
  /** Narrative paragraph; null on rows written before F1. */
  @Column({ type: 'text', nullable: true }) evidenceSummary: string | null;
  @Column({ type: 'jsonb' }) recommendations: Recommendation[];
  @Column({ type: 'jsonb' }) window: AnalysisWindow;
  @Column({ type: 'jsonb' }) coverage: DataCoverage;
  @Column({ type: 'varchar', length: 40 }) analyzerVersion: string;
  /** sha256 of the analysis inputs; a re-run with the same hash returns this row instead of a new version. */
  @Column({ type: 'varchar', length: 64, default: '' }) inputHash: string;
  @Column({ type: 'boolean', default: true }) simulated: boolean;
}
