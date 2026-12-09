import { Global, Module } from '@nestjs/common';
import { RealtimeEmitter } from '../core/realtime';
import { RedisRealtimePublisher } from './redis-realtime-publisher';

/** Worker process: `RealtimeEmitter` publishes through Redis instead of a local socket.io server. */
@Global()
@Module({
  providers: [RedisRealtimePublisher, { provide: RealtimeEmitter, useExisting: RedisRealtimePublisher }],
  exports: [RealtimeEmitter],
})
export class WorkerRealtimeModule {}
