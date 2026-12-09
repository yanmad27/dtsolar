import { Column, Entity, Index } from 'typeorm';
import type { TicketEventType, TicketStatus } from '@dt/shared';
import { TenantEntity } from '../../core/tenant.entity';

/** Immutable history of a ticket (creation, status moves, assignment). Stepper timestamps come from here. */
@Entity('ticket_events')
@Index('idx_ticket_events_org_ticket', ['organizationId', 'ticketId', 'createdAt'])
export class TicketEvent extends TenantEntity {
  @Column({ type: 'bigint', unsigned: true }) ticketId: string;
  @Column({ type: 'varchar', length: 20 }) type: TicketEventType;
  @Column({ type: 'varchar', length: 30, nullable: true }) fromStatus: TicketStatus | null;
  @Column({ type: 'varchar', length: 30, nullable: true }) toStatus: TicketStatus | null;
  /** `assigned` events: the new assignee (NULL = unassigned). */
  @Column({ type: 'bigint', unsigned: true, nullable: true }) assigneeId: string | null;
  @Column({ type: 'bigint', unsigned: true, nullable: true }) actorId: string | null;
  @Column({ type: 'varchar', length: 500, nullable: true }) note: string | null;
}
