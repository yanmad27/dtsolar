import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { RefreshTokenFamily } from './refresh-token-family.entity';

@Entity('refresh_tokens')
@Index('idx_refresh_family', ['familyId'])
@Index('idx_refresh_user', ['organizationId', 'userId'])
export class RefreshToken {
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'BY DEFAULT' }) id: string;
  @Column({ type: 'bigint' }) organizationId: string;
  @Column({ type: 'bigint' }) userId: string;
  @Column({ type: 'bigint' }) familyId: string;
  @ManyToOne(() => RefreshTokenFamily, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'family_id', foreignKeyConstraintName: 'fk_refresh_family' })
  family?: RefreshTokenFamily;
  @Column({ type: 'char', length: 64, unique: true }) tokenHash: string;
  @Column({ type: 'timestamptz', precision: 3 }) expiresAt: Date;
  @Column({ type: 'timestamptz', precision: 3, nullable: true }) revokedAt: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
}
