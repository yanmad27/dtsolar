import { Inject, Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppConfig } from '../../../config/config.module';
import { QueueProcessor, type JobHandler, type JobSchedule } from '../../../core/queue';
import { FileStorageService } from '../file-storage.service';
import { FILES_QUEUE, JOB_FILES_ORPHAN_SWEEP, readSweepConfig, sweepOrphanFiles, sweepStagingUploads } from './orphan-sweep';

/** Daily orphan-file sweep (system job, no tenant). Dry-run unless FILE_SWEEP_DRY_RUN=false; reclaiming blobs of soft-deleted rows additionally needs FILE_SWEEP_RECLAIM_DELETED=true. Logs counts, ids and paths only. */
@Injectable()
export class OrphanSweepProcessor extends QueueProcessor {
  private readonly sweepLog = new Logger(OrphanSweepProcessor.name);
  protected readonly queueName = FILES_QUEUE;
  protected readonly concurrency = 1;
  protected readonly handlers: Record<string, JobHandler<object, unknown>> = {
    [JOB_FILES_ORPHAN_SWEEP]: async () => {
      const cfg = readSweepConfig(this.appCfg);
      const r = await sweepOrphanFiles(this.ds, this.storage, cfg);
      const staging = await sweepStagingUploads(this.storage, cfg);
      this.sweepLog.log(`files.orphan-sweep ${cfg.dryRun ? 'DRY-RUN' : 'DELETE'} (reclaim of soft-deleted blobs ${!cfg.dryRun && cfg.reclaimDeleted ? 'ON' : 'off'}): ${JSON.stringify({ ...r, staging })}`);
      return { ...r, staging };
    },
  };
  protected override readonly schedules: JobSchedule[] = [{ id: 'files-orphan-sweep-daily', pattern: '15 4 * * *', jobName: JOB_FILES_ORPHAN_SWEEP }];
  constructor(@Inject(AppConfig) private readonly appCfg: AppConfig, private readonly ds: DataSource, private readonly storage: FileStorageService) { super(appCfg); }
}
