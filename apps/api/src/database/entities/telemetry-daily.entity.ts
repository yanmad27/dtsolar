import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * Site aggregate per business day (`day` = UTC+7 calendar date). `energy_kwh` is the sum of INTERVAL energy of the
 * site's inverters only (meters/dataloggers excluded); `irradiation_kwh_m2` is the integral of the W/m² samples.
 * PR is derived at read time (never stored, so it can never be NaN).
 */
@Entity('telemetry_daily')
@Index('uq_telemetry_daily_site_day', ['siteId', 'day'], { unique: true })
@Index('idx_telemetry_daily_org_day', ['organizationId', 'day'])
export class TelemetryDaily {
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'BY DEFAULT' }) id: string;
  @Column({ type: 'bigint' }) organizationId: string;
  @Column({ type: 'bigint' }) siteId: string;
  @Column({ type: 'date' }) day: string;
  @Column({ type: 'decimal', precision: 14, scale: 3 }) energyKwh: string;
  @Column({ type: 'decimal', precision: 12, scale: 3 }) peakPowerKw: string;
  @Column({ type: 'decimal', precision: 8, scale: 3 }) irradiationKwhM2: string;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}
