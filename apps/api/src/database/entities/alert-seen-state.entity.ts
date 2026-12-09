import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** Per-USER "seen" mark of an alert (the bell). Absence of a row = unseen. */
@Entity('alert_seen_states')
@Index('uq_alert_seen_user_alert', ['userId', 'alertId'], { unique: true })
@Index('idx_alert_seen_org_user', ['organizationId', 'userId'])
export class AlertSeenState {
  @PrimaryGeneratedColumn({ type: 'bigint', unsigned: true }) id: string;
  @Column({ type: 'bigint', unsigned: true }) organizationId: string;
  @Column({ type: 'bigint', unsigned: true }) userId: string;
  @Column({ type: 'bigint', unsigned: true }) alertId: string;
  @Column({ type: 'datetime', precision: 3 }) seenAt: Date;
  @CreateDateColumn({ type: 'datetime', precision: 6 }) createdAt: Date;
}
