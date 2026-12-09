import { Module } from '@nestjs/common';
import { Clock } from './telemetry.clock';
import { TelemetryController } from './telemetry.controller';
import { TelemetryQueue } from './telemetry.queue';
import { TelemetryService } from './telemetry.service';

/** Producer side + simulate endpoint. The consumer (`TelemetryProcessor`) is registered in WorkerModule only. */
@Module({ controllers: [TelemetryController], providers: [Clock, TelemetryQueue, TelemetryService], exports: [Clock, TelemetryQueue] })
export class TelemetryModule {}
