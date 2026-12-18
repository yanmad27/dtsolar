import { Module } from '@nestjs/common';
import { ThrottleModule } from '../../throttle/throttle.module';
import { BrowserTelemetryController } from './browser-telemetry.controller';
import { BrowserTelemetryLimiter } from './browser-telemetry-limiter';
import { BrowserTelemetryRequestGuard } from './browser-telemetry-request.guard';
import { BrowserTelemetryService } from './browser-telemetry.service';

/** POST /telemetry/browser (#403). Not the device `telemetry` module: nothing here touches the database. */
@Module({ imports: [ThrottleModule], controllers: [BrowserTelemetryController], providers: [BrowserTelemetryLimiter, BrowserTelemetryRequestGuard, BrowserTelemetryService] })
export class BrowserTelemetryModule {}
