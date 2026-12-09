import { Column, Entity, Index } from 'typeorm';
import type { ChecklistItem, Severity, TicketStatus } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';

/**
 * A maintenance ticket. `code` (`BT-YYMMDD-NNNN`) is unique per organization. `openAlertId` mirrors `alertId` while the
 * ticket is not completed (NULL afterwards): its unique index is what keeps "one open ticket per alert" race-safe.
 */
@Entity('tickets')
@Index('uq_tickets_org_code', ['organizationId', 'code'], { unique: true })
@Index('uq_tickets_org_open_alert', ['organizationId', 'openAlertId'], { unique: true })
@Index('idx_tickets_org_status', ['organizationId', 'status'])
@Index('idx_tickets_org_assignee', ['organizationId', 'assigneeId', 'status'])
@Index('idx_tickets_org_site', ['organizationId', 'siteId'])
@Index('idx_tickets_org_created', ['organizationId', 'createdAt'])
export class Ticket extends TenantEntity {
  @Column({ type: 'varchar', length: 20 }) code: string;
  @Column({ type: 'bigint', unsigned: true }) siteId: string;
  @Column({ type: 'bigint', unsigned: true, nullable: true }) alertId: string | null;
  @Column({ type: 'bigint', unsigned: true, nullable: true }) openAlertId: string | null;
  @Column({ type: 'bigint', unsigned: true, nullable: true }) analysisId: string | null;
  @Column({ type: 'varchar', length: 200 }) title: string;
  @Column({ type: 'text', nullable: true }) issue: string | null;
  @Column({ type: 'varchar', length: 20, default: 'trung_binh' }) priority: Severity;
  @Column({ type: 'varchar', length: 30, default: 'moi_tao' }) status: TicketStatus;
  @Column({ type: 'bigint', unsigned: true, nullable: true }) assigneeId: string | null;
  @Column({ type: 'date', nullable: true }) dueDate: string | null;
  @Column({ type: 'text', nullable: true }) notes: string | null;
  @Column({ type: 'json', nullable: true }) checklist: ChecklistItem[] | null;
  @Column({ type: 'datetime', precision: 3, nullable: true }) completedAt: Date | null;
}
