import { Global, Module } from '@nestjs/common';
import { RealtimeEmitter } from '../core/realtime';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeRelay } from './realtime-relay';
import { RealtimeService } from './realtime.service';

/** API process. Inject `RealtimeEmitter` (works identically in the worker, see WorkerRealtimeModule). */
@Global()
@Module({
  providers: [RealtimeGateway, RealtimeService, RealtimeRelay, { provide: RealtimeEmitter, useExisting: RealtimeService }],
  exports: [RealtimeService, RealtimeEmitter, RealtimeRelay],
})
export class RealtimeModule {}
