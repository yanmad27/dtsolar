import { Inject, Injectable } from '@nestjs/common';
import { QueueProducer } from '../../core/queue';
import { AppConfig } from '../../config/config.module';
import { JOB_PURGE_REFRESH_TOKENS, MAINTENANCE_QUEUE, type PurgeRefreshTokensData } from '../../queue/queue.constants';

/** Producer side (API process). The worker process consumes. Example of the core QueueProducer. */
@Injectable()
export class MaintenanceQueueService extends QueueProducer {
  constructor(@Inject(AppConfig) cfg: AppConfig) {
    super(MAINTENANCE_QUEUE, cfg);
  }
  /** System job (no tenant). A fixed-window `jobId` would dedupe repeated clicks; omitted here so operators can re-run on demand. */
  enqueuePurgeRefreshTokens(data: PurgeRefreshTokensData = {}): Promise<string> {
    return this.enqueue(JOB_PURGE_REFRESH_TOKENS, data);
  }
}
