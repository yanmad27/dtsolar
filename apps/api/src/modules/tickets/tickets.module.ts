import { Module } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RoleCode } from '@dt/shared';
import { FileLinkRegistry } from '../../core/file-links';
import { Ticket } from '../../database/entities/ticket.entity';
import { AlertsModule } from '../alerts/alerts.module';
import { TelemetryModule } from '../telemetry/telemetry.module';
import { TicketsController } from './tickets.controller';
import { TicketsService } from './tickets.service';

@Module({
  imports: [AlertsModule, TelemetryModule],
  controllers: [TicketsController],
  providers: [TicketsService],
  exports: [TicketsService],
})
export class TicketsModule {
  constructor(registry: FileLinkRegistry, @InjectRepository(Ticket) tickets: Repository<Ticket>) {
    // A technician reaches the files of tickets assigned to them only; every other role sees all tickets of its org
    // (the org check itself is core's). Decided by id: a missing / soft-deleted ticket is looked up with deleted rows
    // and, if it is gone, a technician is refused (404) while other roles still pass (orphan cleanup).
    registry.register('ticket', Ticket, {
      canAccess: async (user, ticketId) => {
        if (user.role !== RoleCode.TECHNICIAN) return true;
        const t = await tickets.findOne({ where: { id: ticketId, organizationId: user.organizationId }, select: { id: true, assigneeId: true }, withDeleted: true });
        return t?.assigneeId === user.userId;
      },
    });
  }
}
