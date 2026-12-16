import { Column, CreateDateColumn, DeleteDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('organizations')
export class Organization {
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'BY DEFAULT' }) id: string;
  @Column({ type: 'varchar', length: 50, unique: true, collation: 'ci_ai' }) code: string;
  @Column({ type: 'varchar', length: 255 }) name: string;
  /** True only for orgs created by the seed script (demo tenants). Never settable through the API. */
  @Column({ type: 'boolean', default: false }) isDemo: boolean;
  /** Demo org explicitly allowed ONE real vendor connection (locked against edits). Set only by migration; never settable through the API. */
  @Column({ name: 'allow_real_connections', type: 'boolean', default: false }) allowRealConnections: boolean;
  /** SolaX OAuth sign-in switch for a flagged demo org. Default 0 (off); never set by seed/demo-reset or the API: an operator flips it with SQL. */
  @Column({ name: 'solax_oauth_enabled', type: 'boolean', default: false }) solaxOauthEnabled: boolean;
  /** Time of the org's last alert detection run (UTC); null before the first. */
  @Column({ name: 'last_detection_at', type: 'timestamptz', precision: 3, nullable: true, default: null }) lastDetectionAt: Date | null;
  /** Fixed demo "now" (UTC) for this org; null = real time. Never advances. */
  @Column({ name: 'demo_now', type: 'timestamptz', precision: 0, nullable: true, default: null }) demoNow: Date | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
  @DeleteDateColumn({ type: 'timestamptz' }) deletedAt: Date | null;
}
