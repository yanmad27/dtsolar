import { Module } from '@nestjs/common';
import { TelemetryController } from './telemetry.controller';
import { TelemetryQueue } from './telemetry.queue';
import { TelemetryService } from './telemetry.service';

/** Producer side + simulate endpoint. The consumer (`TelemetryProcessor`) is registered in WorkerModule only. */
@Module({ controllers: [TelemetryController], providers: [TelemetryQueue, TelemetryService], exports: [TelemetryQueue] })
export class TelemetryModule {}
