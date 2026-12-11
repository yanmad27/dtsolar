import { Module } from '@nestjs/common';
import { LogsWriterService } from '../logs-writer.service';
import { LogsPurgeProcessor } from './logs-purge.processor';

/** Worker-side log persistence (same buffer, source 'worker') and the `logs.purge` job. Imported by WorkerModule. */
@Module({ providers: [LogsWriterService, LogsPurgeProcessor] })
export class LogsWorkerModule {}
