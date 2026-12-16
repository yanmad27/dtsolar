import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Per-organization, per-local-day counter behind `tickets.code`; written only by raw SQL upsert in tickets.service. */
@Entity('ticket_sequences')
export class TicketSequence {
  @PrimaryColumn({ type: 'bigint' }) organizationId: string;
  @PrimaryColumn({ type: 'char', length: 6 }) day: string;
  @Column({ type: 'int' }) lastValue: number;
}
