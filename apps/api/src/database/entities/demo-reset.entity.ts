import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Global (not tenant) ledger of consumed DEMO_RESET_TOKENs; see seeds/demo-reset.ts. */
@Entity('demo_resets')
export class DemoReset {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true }) id: string;
  @Column({ type: 'char', length: 64, unique: true, name: 'token_hash' }) tokenHash: string;
  @Column({ type: 'varchar', length: 255 }) orgs: string;
  @Column({ type: 'datetime', precision: 3, default: () => 'CURRENT_TIMESTAMP(3)' }) consumedAt: Date;
}
