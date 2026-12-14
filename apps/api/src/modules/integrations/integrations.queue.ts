import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../common/decorators';
import { AppConfig } from '../../config/config.module';
import { QueueProducer } from '../../core/queue';
export const INTEGRATIONS_QUEUE = 'vendor-integrations';
@Injectable()
export class IntegrationsQueue extends QueueProducer {
  constructor(cfg: AppConfig) { super(INTEGRATIONS_QUEUE, cfg); }
  sync(user: Pick<AuthUser, 'organizationId'>, connectionId: string): Promise<string> {
    return this.enqueue('sync', { connectionId }, { user, jobId: `vendor-sync-${connectionId}-${Math.floor(Date.now() / 300_000)}`, attempts: 1 });
  }
}
