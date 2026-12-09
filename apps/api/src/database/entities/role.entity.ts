import { Column, Entity, Index } from 'typeorm';
import type { PermissionCode } from '@dt/shared';
import { TenantEntity } from './tenant.entity';

@Entity('roles')
@Index('uq_roles_org_code', ['organizationId', 'code'], { unique: true })
export class Role extends TenantEntity {
  @Column({ type: 'varchar', length: 50 }) code: string;
  @Column({ type: 'varchar', length: 100 }) name: string;
  @Column({ type: 'json' }) permissions: PermissionCode[];
}
