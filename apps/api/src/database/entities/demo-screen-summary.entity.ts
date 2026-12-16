import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** Authored per-screen figures for demo orgs that domain data cannot express (R2). Read via DemoSummariesService only. */
@Entity('demo_screen_summaries')
@Index('uq_demo_summaries_key', ['organizationId', 'screen', 'metricKey', 'scopeKey', 'rangeKey'], { unique: true })
export class DemoScreenSummary {
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'BY DEFAULT' }) id: string;
  @Column({ type: 'bigint' }) organizationId: string;
  @Column({ type: 'varchar', length: 32 }) screen: string;
  @Column({ type: 'varchar', length: 64 }) metricKey: string;
  @Column({ type: 'varchar', length: 64, default: 'org' }) scopeKey: string;
  @Column({ type: 'varchar', length: 16 }) rangeKey: string;
  @Column({ type: 'jsonb' }) value: unknown;
  @CreateDateColumn({ type: 'timestamptz', precision: 6 }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz', precision: 6 }) updatedAt: Date;
}
