import { Module } from '@nestjs/common';
import { LogQueryService } from './log-query.service';
import { LogsController } from './logs.controller';
import { LogsWriterService } from './logs-writer.service';

/** Async batched persistence of structured logs + org-scoped read API. `LogQueryService` is exported for the support module. */
@Module({ controllers: [LogsController], providers: [LogsWriterService, LogQueryService], exports: [LogQueryService] })
export class LogsModule {}
