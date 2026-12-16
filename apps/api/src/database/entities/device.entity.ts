import { Column, Entity, Index } from 'typeorm';
import type { ConnectorVendor, DeviceStatus, DeviceType } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';

@Entity('devices')
@Index('uq_devices_org_serial', ['organizationId', 'serial'], { unique: true })
@Index('idx_devices_org_site', ['organizationId', 'siteId'])
@Index('idx_devices_org_type', ['organizationId', 'type'])
@Index('idx_devices_org_vendor', ['organizationId', 'vendor'])
export class Device extends TenantEntity {
  @Column({ type: 'bigint' }) siteId: string;
  @Column({ type: 'varchar', length: 20 }) type: DeviceType;
  @Column({ type: 'varchar', length: 30 }) vendor: ConnectorVendor;
  @Column({ type: 'varchar', length: 100, nullable: true }) model: string | null;
  @Column({ type: 'varchar', length: 100, collation: 'ci_ai' }) serial: string;
  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true }) ratedKw: string | null;
  @Column({ type: 'varchar', length: 20, default: 'online' }) status: DeviceStatus;
}
