import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** Durable per-session row: the lock target that serializes rotation vs replay/logout. */
@Entity('refresh_token_families')
@Index('idx_rtf_org_user', ['organizationId', 'userId'])
export class RefreshTokenFamily {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true }) id: string;
  @Column({ type: 'bigint', unsigned: true }) organizationId: string;
  @Column({ type: 'bigint', unsigned: true }) userId: string;
  @Column({ type: 'datetime', precision: 3, nullable: true }) revokedAt: Date | null;
  @CreateDateColumn() createdAt: Date;
  @UpdateDateColumn() updatedAt: Date;
}
