import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** Durable per-session row: the lock target that serializes rotation vs replay/logout. */
@Entity('refresh_token_families')
@Index('idx_rtf_org_user', ['organizationId', 'userId'])
export class RefreshTokenFamily {
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'BY DEFAULT' }) id: string;
  @Column({ type: 'bigint' }) organizationId: string;
  @Column({ type: 'bigint' }) userId: string;
  @Column({ type: 'timestamptz', precision: 3, nullable: true }) revokedAt: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}
