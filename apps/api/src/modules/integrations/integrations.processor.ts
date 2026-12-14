import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../config/config.module';
import { QueueProcessor, type JobHandler, type JobSchedule } from '../../core/queue';
import { isDecimalId } from '../../core/validators';
import { IntegrationsService } from './integrations.service';
import { INTEGRATIONS_QUEUE, IntegrationsQueue } from './integrations.queue';

@Injectable()
export class IntegrationsProcessor extends QueueProcessor {
  protected readonly queueName = INTEGRATIONS_QUEUE;
  protected override readonly concurrency = 1;
  protected override readonly schedules: JobSchedule[] = [{ id: 'vendor-poll', pattern: '* * * * *', jobName: 'poll' }];
  protected readonly handlers: Record<string, JobHandler<never, unknown>> = {
    poll: async () => {
      await this.service.expireStale();
      for (const c of await this.service.due()) await this.producer.sync({ organizationId: c.organizationId }, c.id);
    },
    sync: (async ({ data, requireOrganizationId }) => {
      if (!isDecimalId(data.connectionId)) throw new Error('Invalid connection id');
      return this.service.sync(requireOrganizationId(), data.connectionId);
    }) as JobHandler<{ connectionId: string }>,
  } as Record<string, JobHandler<never, unknown>>;
  constructor(cfg: AppConfig, private readonly service: IntegrationsService, private readonly producer: IntegrationsQueue) { super(cfg); }
}
