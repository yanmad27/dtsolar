import { Controller, Get } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { HealthDto } from '@dt/shared';
import { Public } from '../common/decorators';
import { RealtimeRelay } from '../realtime/realtime-relay';
import { RedisService } from './redis.service';

@Controller('health')
export class HealthController {
  constructor(@InjectDataSource() private readonly ds: DataSource, private readonly redis: RedisService, private readonly relay: RealtimeRelay) {}

  @Public() @Get()
  async check(): Promise<HealthDto & { realtime: 'ok' | 'degraded' }> {
    const db = await this.ds.query('SELECT 1').then(() => true, () => false);
    const redis = await this.redis.ping();
    return { status: db && redis ? 'ok' : 'degraded', db: db ? 'up' : 'down', redis: redis ? 'up' : 'down', realtime: this.relay.state() };
  }
}
