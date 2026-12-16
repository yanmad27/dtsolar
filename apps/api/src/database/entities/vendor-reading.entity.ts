import { Column, CreateDateColumn, Entity, ForeignKey, Index, PrimaryColumn } from 'typeorm';
import { Device } from './device.entity';
import { Organization } from './organization.entity';
import { Site } from './site.entity';
import { VendorConnection } from './vendor-connection.entity';
/** Snapshots/counters are isolated from simulator slots and never treated as interval energy. */
@Entity('vendor_readings')
@Index('idx_vendor_reading_org_site_time', ['organizationId', 'siteId', 'recordedAt'])
@ForeignKey(() => Organization, ['organizationId'], ['id'], { name: 'fk_vendor_reading_org' })
@ForeignKey(() => VendorConnection, ['connectionId'], ['id'], { name: 'fk_vendor_reading_connection' })
@ForeignKey(() => Site, ['siteId'], ['id'], { name: 'fk_vendor_reading_site' })
@ForeignKey(() => Device, ['deviceId'], ['id'], { name: 'fk_vendor_reading_device' })
export class VendorReading {
  @Column({ type: 'bigint' }) organizationId: string;
  @PrimaryColumn({ type: 'bigint' }) connectionId: string;
  @Column({ type: 'bigint' }) siteId: string;
  @PrimaryColumn({ type: 'bigint' }) deviceId: string;
  @PrimaryColumn({ type: 'timestamptz', precision: 0 }) recordedAt: Date;
  @Column({ type: 'varchar', length: 10 }) status: 'online' | 'offline' | 'warning';
  @Column({ type: 'jsonb' }) metrics: Record<string, number | null>;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}
