import { Module } from '@nestjs/common';
import { IntegrationsDataModule } from '../integrations/integrations.module';
import { DemoSummariesModule } from '../demo-summaries/demo-summaries.module';
import { TelemetryModule } from '../telemetry/telemetry.module';
import { MonitoringController, SiteEventsController } from './monitoring.controller';
import { MonitoringService } from './monitoring.service';

@Module({ imports: [IntegrationsDataModule, TelemetryModule, DemoSummariesModule], controllers: [MonitoringController, SiteEventsController], providers: [MonitoringService] })
export class MonitoringModule {}
