import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Global (not tenant) ledger of consumed DEMO_RESET_TOKENs; see seeds/demo-reset.ts. */
@Entity('demo_resets')
export class DemoReset {
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'BY DEFAULT' }) id: string;
  @Column({ type: 'char', length: 64, unique: true, name: 'token_hash' }) tokenHash: string;
  @Column({ type: 'varchar', length: 255 }) orgs: string;
  @Column({ type: 'varchar', length: 12, default: 'committed' }) status: 'committed' | 'done';
  @Column({ type: 'jsonb', nullable: true, name: 'file_manifest' }) fileManifest: string[] | null;
  @Column({ type: 'timestamptz', precision: 3, default: () => 'now()' }) consumedAt: Date;
  @Column({ type: 'timestamptz', precision: 3, nullable: true }) doneAt: Date | null;
}
