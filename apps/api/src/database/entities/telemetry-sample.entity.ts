import { Column, CreateDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

/**
 * One device reading every 15 min (`recorded_at` UTC). High volume, so no audit/soft-delete columns; rows are written
 * only by the simulator (raw upsert) and removed with their site. Idempotency key: (device_id, recorded_at).
 * `energy_interval_kwh` = energy of THIS interval (summable); `energy_total_kwh` = lifetime counter (never summed).
 */
@Entity('telemetry_samples')
@Index('idx_telemetry_site_ts', ['siteId', 'recordedAt'])
@Index('idx_telemetry_org_ts', ['organizationId', 'recordedAt'])
export class TelemetrySample {
  @Column({ type: 'bigint' }) organizationId: string;
  @Column({ type: 'bigint' }) siteId: string;
  @PrimaryColumn({ type: 'bigint' }) deviceId: string;
  @PrimaryColumn({ type: 'timestamptz', precision: 0 }) recordedAt: Date;
  @Column({ type: 'decimal', precision: 12, scale: 3 }) powerKw: string;
  @Column({ type: 'decimal', precision: 12, scale: 4 }) energyIntervalKwh: string;
  @Column({ type: 'decimal', precision: 16, scale: 3 }) energyTotalKwh: string;
  @Column({ type: 'decimal', precision: 8, scale: 2, nullable: true }) voltageV: string | null;
  @Column({ type: 'decimal', precision: 8, scale: 2, nullable: true }) currentA: string | null;
  @Column({ type: 'decimal', precision: 6, scale: 2, nullable: true }) temperatureC: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}
