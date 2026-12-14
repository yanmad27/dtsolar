import { Column, Entity, Index } from 'typeorm';
import type { ConnectorVendor, IntegrationMode } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';
@Entity('vendor_connections')
@Index('uq_vendor_connection_org_site', ['organizationId', 'siteId'], { unique: true })
export class VendorConnection extends TenantEntity {
  @Column({ type: 'bigint', unsigned: true }) siteId: string;
  @Column({ type: 'varchar', length: 32 }) vendor: ConnectorVendor;
  @Column({ type: 'varchar', length: 10 }) mode: IntegrationMode;
  @Column({ type: 'varchar', length: 120 }) externalPlantId: string;
  @Column({ type: 'json' }) config: Record<string, string>;
  @Column({ type: 'text', nullable: true, select: false }) encryptedCredentials: string | null;
  @Column({ type: 'boolean', default: true }) enabled: boolean;
  @Column({ type: 'varchar', length: 12, default: 'pending' }) status: 'pending' | 'connected' | 'error' | 'paused';
  @Column({ type: 'varchar', length: 255, nullable: true }) statusMessage: string | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) lastAttemptAt: Date | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) lastSuccessAt: Date | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) lastSampleAt: Date | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) lockedUntil: Date | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) leaseId: string | null;
}
