import { Column, Entity, Index } from 'typeorm';
import type { ConnectorConfig, ConnectorVendor, SiteConnectionStatus, SiteLifecycleStage, SiteStatus, SiteSystemType } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';

@Entity('sites')
@Index('uq_sites_org_slug', ['organizationId', 'slug'], { unique: true })
@Index('uq_sites_org_code', ['organizationId', 'code'], { unique: true })
@Index('idx_sites_org_customer', ['organizationId', 'customerId'])
@Index('idx_sites_org_status', ['organizationId', 'status'])
@Index('idx_sites_org_stage', ['organizationId', 'lifecycleStage'])
@Index('idx_sites_org_province', ['organizationId', 'province'])
@Index('idx_sites_org_name', ['organizationId', 'name'])
export class Site extends TenantEntity {
  @Column({ type: 'varchar', length: 12, default: 'simulated' }) telemetrySource: 'simulated' | 'vendor';
  @Column({ type: 'bigint' }) customerId: string;
  @Column({ type: 'varchar', length: 200 }) name: string;
  @Column({ type: 'varchar', length: 100, collation: 'ci_ai' }) slug: string;
  @Column({ type: 'varchar', length: 30, nullable: true, collation: 'ci_ai' }) code: string | null;
  @Column({ type: 'varchar', length: 300, nullable: true }) address: string | null;
  @Column({ type: 'varchar', length: 100, nullable: true }) province: string | null;
  @Column({ type: 'decimal', precision: 10, scale: 7, nullable: true }) latitude: string | null;
  @Column({ type: 'decimal', precision: 10, scale: 7, nullable: true }) longitude: string | null;
  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 }) capacityKwp: string;
  @Column({ type: 'date', nullable: true }) commissioningDate: string | null;
  @Column({ type: 'varchar', length: 20, default: 'van_hanh' }) lifecycleStage: SiteLifecycleStage;
  @Column({ type: 'varchar', length: 20, default: 'dang_hoat_dong' }) status: SiteStatus;
  @Column({ type: 'varchar', length: 30, nullable: true }) connectorVendor: ConnectorVendor | null;
  @Column({ type: 'jsonb', nullable: true }) connectorConfig: ConnectorConfig | null;
  @Column({ type: 'varchar', length: 20, nullable: true }) systemType: SiteSystemType | null;
  @Column({ type: 'int', nullable: true }) inverterCount: number | null;
  @Column({ type: 'varchar', length: 20, default: 'chua_ket_noi' }) connectionStatus: SiteConnectionStatus;
  @Column({ type: 'varchar', length: 500, nullable: true }) notes: string | null;
}
