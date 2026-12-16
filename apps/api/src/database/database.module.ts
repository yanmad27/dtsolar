import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { buildDataSourceOptions } from './data-source';
import { AlertSeenState } from './entities/alert-seen-state.entity';
import { AlertAnalysis } from './entities/alert-analysis.entity';
import { Alert } from './entities/alert.entity';
import { AppLog } from './entities/app-log.entity';
import { OnboardingProgress } from './entities/onboarding-progress.entity';
import { SupportReport } from './entities/support-report.entity';
import { CustomerActivity } from './entities/customer-activity.entity';
import { Customer } from './entities/customer.entity';
import { DemoScreenSummary } from './entities/demo-screen-summary.entity';
import { Device } from './entities/device.entity';
import { File } from './entities/file.entity';
import { ImpactSurveyItem } from './entities/impact-survey-item.entity';
import { Organization } from './entities/organization.entity';
import { RefreshTokenFamily } from './entities/refresh-token-family.entity';
import { RefreshToken } from './entities/refresh-token.entity';
import { Role } from './entities/role.entity';
import { SiteStageHistory } from './entities/site-stage-history.entity';
import { SiteSimulation } from './entities/site-simulation.entity';
import { SiteWeatherSample } from './entities/site-weather-sample.entity';
import { Site } from './entities/site.entity';
import { TelemetryDeviceDaily } from './entities/telemetry-device-daily.entity';
import { TelemetryDaily } from './entities/telemetry-daily.entity';
import { TelemetrySample } from './entities/telemetry-sample.entity';
import { TicketEvent } from './entities/ticket-event.entity';
import { TicketSequence } from './entities/ticket-sequence.entity';
import { Ticket } from './entities/ticket.entity';
import { User } from './entities/user.entity';
import { VendorConnection } from './entities/vendor-connection.entity';
import { VendorReading } from './entities/vendor-reading.entity';

const ENTITIES = [Organization, User, Role, RefreshToken, RefreshTokenFamily, File, Customer, Site, Device, TelemetrySample, SiteWeatherSample, TelemetryDaily, TelemetryDeviceDaily, SiteSimulation, Alert, AlertAnalysis, AlertSeenState, DemoScreenSummary, Ticket, TicketEvent, TicketSequence, AppLog, OnboardingProgress, SupportReport, VendorConnection, VendorReading, SiteStageHistory, CustomerActivity, ImpactSurveyItem];

@Global()
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: () => ({ ...buildDataSourceOptions(), entities: ENTITIES, autoLoadEntities: false }),
    }),
    TypeOrmModule.forFeature(ENTITIES),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
