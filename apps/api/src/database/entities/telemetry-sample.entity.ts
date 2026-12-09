import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * One device reading every 15 min (`recorded_at` UTC). High volume, so no audit/soft-delete columns; rows are written
 * only by the simulator (raw upsert) and removed with their site. Idempotency key: (device_id, recorded_at).
 * `energy_interval_kwh` = energy of THIS interval (summable); `energy_total_kwh` = lifetime counter (never summed).
 */
@Entity('telemetry_samples')
@Index('uq_telemetry_device_ts', ['deviceId', 'recordedAt'], { unique: true })
@Index('idx_telemetry_site_ts', ['siteId', 'recordedAt'])
@Index('idx_telemetry_org_ts', ['organizationId', 'recordedAt'])
export class TelemetrySample {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true }) id: string;
  @Column({ type: 'bigint', unsigned: true }) organizationId: string;
  @Column({ type: 'bigint', unsigned: true }) siteId: string;
  @Column({ type: 'bigint', unsigned: true }) deviceId: string;
  @Column({ type: 'datetime', precision: 0 }) recordedAt: Date;
  @Column({ type: 'decimal', precision: 12, scale: 3 }) powerKw: string;
  @Column({ type: 'decimal', precision: 12, scale: 4 }) energyIntervalKwh: string;
  @Column({ type: 'decimal', precision: 16, scale: 3 }) energyTotalKwh: string;
  @Column({ type: 'decimal', precision: 8, scale: 2, nullable: true }) voltageV: string | null;
  @Column({ type: 'decimal', precision: 8, scale: 2, nullable: true }) currentA: string | null;
  @Column({ type: 'decimal', precision: 6, scale: 2, nullable: true }) temperatureC: string | null;
  @CreateDateColumn() createdAt: Date;
}
