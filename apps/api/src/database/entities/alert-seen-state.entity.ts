import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** Per-USER "seen" mark of an alert (the bell). Absence of a row = unseen. */
@Entity('alert_seen_states')
@Index('uq_alert_seen_org_user_alert', ['organizationId', 'userId', 'alertId'], { unique: true })
export class AlertSeenState {
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'BY DEFAULT' }) id: string;
  @Column({ type: 'bigint' }) organizationId: string;
  @Column({ type: 'bigint' }) userId: string;
  @Column({ type: 'bigint' }) alertId: string;
  @Column({ type: 'timestamptz', precision: 3 }) seenAt: Date;
  @CreateDateColumn({ type: 'timestamptz', precision: 6 }) createdAt: Date;
}
