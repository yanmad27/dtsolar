import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { Role } from './role.entity';
import { TenantEntity } from '../../core/tenant.entity';

@Entity('users')
@Index('uq_users_org_email', ['organizationId', 'email'], { unique: true })
export class User extends TenantEntity {
  @Column({ type: 'varchar', length: 255, collation: 'ci_ai' }) email: string;
  @Column({ type: 'varchar', length: 255 }) passwordHash: string;
  @Column({ type: 'varchar', length: 255 }) fullName: string;
  @Column({ type: 'bigint' }) roleId: string;
  @ManyToOne(() => Role, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'role_id' })
  role?: Role;
  @Column({ type: 'boolean', default: true })
  isActive: boolean;
}
