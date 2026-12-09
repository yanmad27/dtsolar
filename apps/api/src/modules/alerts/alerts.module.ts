import { Module } from '@nestjs/common';
import { AiModule } from '../../ai/ai.module';
import { TelemetryModule } from '../telemetry/telemetry.module';
import { AlertDetectionService } from './alert-detection.service';
import { AlertEvidenceService } from './alert-evidence.service';
import { AlertsController, SiteDetectController } from './alerts.controller';
import { AlertsService } from './alerts.service';

@Module({
  imports: [AiModule, TelemetryModule],
  controllers: [AlertsController, SiteDetectController],
  providers: [AlertsService, AlertDetectionService, AlertEvidenceService],
  exports: [AlertsService, AlertDetectionService],
})
export class AlertsModule {}
