import { Column, Entity, Index } from 'typeorm';
import type { ActivitySource, CustomerActivityType } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';

/** A sales/relationship touchpoint with a customer (call, meeting, survey, quote sent, contract signed, note). `created_by` is the actor. */
@Entity('customer_activities')
@Index('idx_customer_activities_org_customer_occurred', ['organizationId', 'customerId', 'occurredAt'])
export class CustomerActivity extends TenantEntity {
  @Column({ type: 'bigint', unsigned: true }) customerId: string;
  @Column({ type: 'bigint', unsigned: true, nullable: true }) siteId: string | null;
  @Column({ type: 'varchar', length: 20 }) type: CustomerActivityType;
  @Column({ type: 'datetime', precision: 3 }) occurredAt: Date;
  @Column({ type: 'text', nullable: true }) note: string | null;
  @Column({ type: 'varchar', length: 10, default: 'manual' }) source: ActivitySource;
}
