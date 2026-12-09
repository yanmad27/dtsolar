import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('refresh_tokens')
@Index('idx_refresh_family', ['familyId'])
@Index('idx_refresh_user', ['organizationId', 'userId'])
export class RefreshToken {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true }) id: string;
  @Column({ type: 'bigint', unsigned: true }) organizationId: string;
  @Column({ type: 'bigint', unsigned: true }) userId: string;
  @Column({ type: 'varchar', length: 36 }) familyId: string;
  @Column({ type: 'char', length: 64, unique: true }) tokenHash: string;
  @Column({ type: 'datetime', precision: 3 }) expiresAt: Date;
  @Column({ type: 'datetime', precision: 3, nullable: true }) revokedAt: Date | null;
  @CreateDateColumn() createdAt: Date;
}
