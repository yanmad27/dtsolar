import { Column, Entity, ForeignKey, Index } from 'typeorm';
import { Site } from './site.entity';
import type { ConnectorVendor, IntegrationMode } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';
@Entity('vendor_connections')
@Index('uq_vendor_connection_org_site', ['organizationId', 'siteId'], { unique: true })
@Index('idx_vendor_connection_poll', ['enabled', 'mode', 'lastAttemptAt'])
@ForeignKey(() => Site, ['siteId'], ['id'], { name: 'fk_vendor_connection_site' })
export class VendorConnection extends TenantEntity {
  @Column({ type: 'bigint' }) siteId: string;
  @Column({ type: 'varchar', length: 32 }) vendor: ConnectorVendor;
  @Column({ type: 'varchar', length: 10 }) mode: IntegrationMode;
  @Column({ type: 'varchar', length: 120 }) externalPlantId: string;
  @Column({ type: 'jsonb' }) config: Record<string, string>;
  @Column({ type: 'text', nullable: true, select: false }) encryptedCredentials: string | null;
  @Column({ type: 'boolean', default: true }) enabled: boolean;
  @Column({ type: 'varchar', length: 12, default: 'pending' }) status: 'pending' | 'connected' | 'error' | 'paused';
  @Column({ type: 'varchar', length: 255, nullable: true }) statusMessage: string | null;
  @Column({ type: 'timestamptz', precision: 3, nullable: true }) lastAttemptAt: Date | null;
  @Column({ type: 'timestamptz', precision: 3, nullable: true }) lastSuccessAt: Date | null;
  @Column({ type: 'timestamptz', precision: 3, nullable: true }) lastSampleAt: Date | null;
  @Column({ type: 'timestamptz', precision: 3, nullable: true }) lockedUntil: Date | null;
  @Column({ type: 'varchar', length: 36, nullable: true }) leaseId: string | null;
}
