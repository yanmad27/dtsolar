import { Module } from '@nestjs/common';
import { ConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { MaintenanceProcessor } from './modules/maintenance/maintenance.processor';

/** Worker process root: no HTTP, only config + DB + queue consumers. */
@Module({ imports: [ConfigModule, DatabaseModule], providers: [MaintenanceProcessor] })
export class WorkerModule {}
