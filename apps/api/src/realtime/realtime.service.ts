import { Injectable } from '@nestjs/common';
import { orgRoom, RealtimeGateway } from './realtime.gateway';

/** Emit events to every connected client of one organization. */
@Injectable()
export class RealtimeService {
  constructor(private readonly gateway: RealtimeGateway) {}
  emitToOrg(organizationId: string, event: string, payload: unknown): void {
    this.gateway.server.to(orgRoom(organizationId)).emit(event, payload);
  }
}
