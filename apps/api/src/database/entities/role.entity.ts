import { Column, Entity, Index } from 'typeorm';
import { TenantEntity } from '../../core/tenant.entity';

@Entity('roles')
@Index('uq_roles_org_code', ['organizationId', 'code'], { unique: true })
export class Role extends TenantEntity {
  @Column({ type: 'varchar', length: 50, collation: 'ci_ai' }) code: string;
  @Column({ type: 'varchar', length: 100 }) name: string;
  @Column({ type: 'jsonb' }) permissions: string[];
}
