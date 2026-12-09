import type { AlertDto, TicketCreatedEvent, TicketStatusChangedEvent, TicketUpdatedEvent } from '@dt/shared';

/** Server → client events of the tickets slice (room `org:<id>` only). */
declare module '../../core/realtime' {
  interface RealtimeEventMap {
    'ticket.created': TicketCreatedEvent;
    'ticket.updated': TicketUpdatedEvent;
    'ticket.status_changed': TicketStatusChangedEvent;
    'alert.updated': { alert: AlertDto };
  }
}
