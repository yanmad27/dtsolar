import { Column, Entity, Index } from 'typeorm';
import type { CustomerStatus, CustomerType } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';

@Entity('customers')
@Index('uq_customers_org_code', ['organizationId', 'code'], { unique: true })
@Index('idx_customers_org_status', ['organizationId', 'status'])
@Index('idx_customers_org_type', ['organizationId', 'type'])
@Index('idx_customers_org_province', ['organizationId', 'province'])
@Index('idx_customers_org_name', ['organizationId', 'name'])
export class Customer extends TenantEntity {
  @Column({ type: 'varchar', length: 30, collation: 'ci_ai' }) code: string;
  @Column({ type: 'varchar', length: 200 }) name: string;
  @Column({ type: 'varchar', length: 20, default: 'doanh_nghiep' }) type: CustomerType;
  @Column({ type: 'varchar', length: 20, default: 'active' }) status: CustomerStatus;
  @Column({ type: 'varchar', length: 20, nullable: true }) taxCode: string | null;
  @Column({ type: 'varchar', length: 120, nullable: true }) contactName: string | null;
  @Column({ type: 'varchar', length: 30, nullable: true }) contactSalutation: string | null;
  @Column({ type: 'varchar', length: 120, nullable: true }) contactTitle: string | null;
  @Column({ type: 'varchar', length: 30, nullable: true }) phone: string | null;
  @Column({ type: 'varchar', length: 200, nullable: true }) email: string | null;
  @Column({ type: 'varchar', length: 300, nullable: true }) address: string | null;
  @Column({ type: 'varchar', length: 100, nullable: true }) province: string | null;
  @Column({ type: 'text', nullable: true }) notes: string | null;
}
