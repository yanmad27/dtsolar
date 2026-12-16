import { Module } from '@nestjs/common';
import { IntegrationsDataModule } from './modules/integrations/integrations.module';
import { IntegrationsProcessor } from './modules/integrations/integrations.processor';
import { ConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { MaintenanceProcessor } from './modules/maintenance/maintenance.processor';
import { Clock } from './core/clock';
import { TelemetryProcessor } from './modules/telemetry/telemetry.processor';
import { LogsWorkerModule } from './modules/logs/worker/logs-worker.module';
import { SupportWorkerModule } from './modules/support/reports/support-worker.module';
import { FilesWorkerModule } from './modules/files/worker/files-worker.module';
import { WorkerRealtimeModule } from './realtime/worker-realtime.module';

/**
 * Worker process root: no HTTP, only config + DB + realtime publisher + queue consumers.
 * Register every `QueueProcessor` subclass in `providers`; inject `RealtimeEmitter` to push events to an org's sockets.
 */
@Module({ imports: [IntegrationsDataModule, ConfigModule, DatabaseModule, WorkerRealtimeModule, LogsWorkerModule, SupportWorkerModule, FilesWorkerModule], providers: [IntegrationsProcessor, Clock, MaintenanceProcessor, TelemetryProcessor] })
export class WorkerModule {}
