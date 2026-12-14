import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
/** Snapshots/counters are isolated from simulator slots and never treated as interval energy. */
@Entity('vendor_readings')
@Index('uq_vendor_reading_device_time', ['connectionId', 'deviceId', 'recordedAt'], { unique: true })
@Index('idx_vendor_reading_org_site_time', ['organizationId', 'siteId', 'recordedAt'])
export class VendorReading {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true }) id: string;
  @Column({ type: 'bigint', unsigned: true }) organizationId: string;
  @Column({ type: 'bigint', unsigned: true }) connectionId: string;
  @Column({ type: 'bigint', unsigned: true }) siteId: string;
  @Column({ type: 'bigint', unsigned: true }) deviceId: string;
  @Column({ type: 'datetime', precision: 0 }) recordedAt: Date;
  @Column({ type: 'varchar', length: 10 }) status: 'online' | 'offline' | 'warning';
  @Column({ type: 'json' }) metrics: Record<string, number | null>;
  @CreateDateColumn() createdAt: Date;
}
