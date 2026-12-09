import { Module } from '@nestjs/common';
import { TelemetryModule } from '../telemetry/telemetry.module';
import { MonitoringController } from './monitoring.controller';
import { MonitoringService } from './monitoring.service';

@Module({ imports: [TelemetryModule], controllers: [MonitoringController], providers: [MonitoringService] })
export class MonitoringModule {}
