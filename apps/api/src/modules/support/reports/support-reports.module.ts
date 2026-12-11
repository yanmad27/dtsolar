import { Module } from '@nestjs/common';
import { LogsModule } from '../../logs/logs.module';
import { SupportReportsController } from './support-reports.controller';
import { SupportReportsService } from './support-reports.service';
import { SupportQueue } from './support.queue';

/** Owned by H2: POST/GET /support/reports (API side). The queue consumer lives in SupportWorkerModule. */
@Module({ imports: [LogsModule], controllers: [SupportReportsController], providers: [SupportReportsService, SupportQueue] })
export class SupportReportsModule {}
