import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** Energy of ONE inverter per local day (kWh, interval energy); lets month/year views show per-inverter energy without scanning samples. */
@Entity('telemetry_device_daily')
@Index('uq_device_daily_device_day', ['deviceId', 'day'], { unique: true })
@Index('idx_device_daily_site_day', ['siteId', 'day'])
@Index('idx_device_daily_org_day', ['organizationId', 'day'])
export class TelemetryDeviceDaily {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true }) id: string;
  @Column({ type: 'bigint', unsigned: true }) organizationId: string;
  @Column({ type: 'bigint', unsigned: true }) siteId: string;
  @Column({ type: 'bigint', unsigned: true }) deviceId: string;
  @Column({ type: 'date' }) day: string;
  @Column({ type: 'decimal', precision: 14, scale: 3 }) energyKwh: string;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
