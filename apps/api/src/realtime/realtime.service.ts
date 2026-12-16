import { Injectable } from '@nestjs/common';
import { RealtimeEmitter, type RealtimeEventMap, type RealtimeEventName } from '../core/realtime';
import { orgRoom, RealtimeGateway } from './realtime.gateway';

/** API-process emitter: emit to every connected client of one organization, on every API instance (Redis adapter). */
@Injectable()
export class RealtimeService extends RealtimeEmitter {
  constructor(private readonly gateway: RealtimeGateway) { super(); }
  emitToOrg<K extends RealtimeEventName>(organizationId: string, event: K, payload: RealtimeEventMap[K]): void {
    this.gateway.server.to(orgRoom(organizationId)).emit(event, payload);
  }
  /** This instance's sockets only (used by the relay, which runs on every instance). */
  emitToOrgLocal<K extends RealtimeEventName>(organizationId: string, event: K, payload: RealtimeEventMap[K]): void {
    this.gateway.server.local.to(orgRoom(organizationId)).emit(event, payload);
  }
}
