import { Injectable } from '@nestjs/common';
import { RealtimeEmitter, type RealtimeEventMap, type RealtimeEventName } from '../core/realtime';
import { orgRoom, RealtimeGateway } from './realtime.gateway';

/** API-process emitter: emit to every connected client of one organization (local socket.io server). */
@Injectable()
export class RealtimeService extends RealtimeEmitter {
  constructor(private readonly gateway: RealtimeGateway) { super(); }
  emitToOrg<K extends RealtimeEventName>(organizationId: string, event: K, payload: RealtimeEventMap[K]): void {
    this.gateway.server.to(orgRoom(organizationId)).emit(event, payload);
  }
}
