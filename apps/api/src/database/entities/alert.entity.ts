import { Column, Entity, Index } from 'typeorm';
import type { AlertDetail, AlertStatus, AlertType, Severity } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';

/**
 * A detected abnormal output drop of ONE inverter on ONE local day (`window_date`). Dedup key
 * `(organization_id, site_id, device_id, type, window_date)`: detecting again updates the same row.
 * Values come from the stored (simulated) telemetry, hence `simulated`.
 */
@Entity('alerts')
@Index('uq_alerts_dedup', ['organizationId', 'siteId', 'deviceId', 'type', 'windowDate'], { unique: true })
@Index('uq_alerts_org_fixture', ['organizationId', 'fixtureKey'], { unique: true })
@Index('idx_alerts_org_detected', ['organizationId', 'detectedAt'])
@Index('idx_alerts_org_site_detected', ['organizationId', 'siteId', 'detectedAt'])
@Index('idx_alerts_org_status_severity', ['organizationId', 'status', 'severity'])
export class Alert extends TenantEntity {
  @Column({ type: 'bigint', unsigned: true }) siteId: string;
  /** null = site-level alert. */
  @Column({ type: 'bigint', unsigned: true, nullable: true }) deviceId: string | null;
  @Column({ type: 'varchar', length: 30 }) type: AlertType;
  @Column({ type: 'varchar', length: 20 }) severity: Severity;
  @Column({ type: 'varchar', length: 20, default: 'mo' }) status: AlertStatus;
  @Column({ type: 'varchar', length: 200 }) title: string;
  @Column({ type: 'varchar', length: 500 }) description: string;
  /** Structured per-type detail (docs/api-contract.md); null on rows written before F1. */
  @Column({ type: 'json', nullable: true }) detail: AlertDetail | null;
  /** Local (UTC+7) day that was compared. */
  @Column({ type: 'date' }) windowDate: string;
  /** End (UTC) of the compared window at the latest detection. */
  @Column({ type: 'datetime', precision: 3 }) windowEnd: Date;
  @Column({ type: 'datetime', precision: 3 }) detectedAt: Date;
  @Column({ type: 'datetime', precision: 3 }) lastDetectedAt: Date;
  /** Positive: % below the baseline. */
  @Column({ type: 'decimal', precision: 6, scale: 2 }) dropPct: string;
  @Column({ type: 'decimal', precision: 14, scale: 3 }) baselineValue: string;
  @Column({ type: 'decimal', precision: 14, scale: 3 }) currentValue: string;
  @Column({ type: 'varchar', length: 10, default: 'kWh' }) unit: string;
  @Column({ type: 'decimal', precision: 5, scale: 2 }) thresholdPct: string;
  @Column({ type: 'smallint', unsigned: true }) expectedSlots: number;
  @Column({ type: 'smallint', unsigned: true }) currentSlots: number;
  @Column({ type: 'smallint', unsigned: true }) baselineDays: number;
  /** Stable demo key (e.g. `alert-la1-output-drop`); unique per org. */
  @Column({ type: 'varchar', length: 60, nullable: true }) fixtureKey: string | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) seenAt: Date | null;
  @Column({ type: 'bigint', unsigned: true, nullable: true }) seenBy: string | null;
  /** `site_simulations.revision` the numbers were measured under; an analysis is refused (409) once it moved. */
  @Column({ type: 'int', default: -1 }) simRevision: number;
  @Column({ type: 'boolean', default: true }) simulated: boolean;
}
