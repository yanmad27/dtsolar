import { Module } from '@nestjs/common';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { AiModule } from './ai/ai.module';
import { AuthModule } from './auth/auth.module';
import { CommonModule } from './common/common.module';
import { ConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { UsersModule } from './users/users.module';
import { CustomersModule } from './modules/customers/customers.module';
import { LeadsModule } from './modules/leads/leads.module';
import { SurveysModule } from './modules/surveys/surveys.module';
import { QuotationsModule } from './modules/quotations/quotations.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { SitesModule } from './modules/sites/sites.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { DevicesModule } from './modules/devices/devices.module';
import { ConnectorsModule } from './modules/connectors/connectors.module';
import { TelemetryModule } from './modules/telemetry/telemetry.module';
import { MonitoringModule } from './modules/monitoring/monitoring.module';
import { AlertsModule } from './modules/alerts/alerts.module';
import { TicketsModule } from './modules/tickets/tickets.module';
import { TechniciansModule } from './modules/technicians/technicians.module';
import { MaintenanceModule } from './modules/maintenance/maintenance.module';
import { ReportsModule } from './modules/reports/reports.module';
import { FilesModule } from './modules/files/files.module';
import { SearchModule } from './modules/search/search.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { LogsModule } from './modules/logs/logs.module';
import { BrowserTelemetryModule } from './modules/browser-telemetry/browser-telemetry.module';
import { SupportModule } from './modules/support/support.module';
import { DemoScenarioModule } from './modules/demo-scenario/demo-scenario.module';
import { RealtimeModule } from './realtime/realtime.module';
import { ObservabilityModule } from './observability/exception-span.interceptor';

@Module({
  imports: [
    IntegrationsModule, ConfigModule, DatabaseModule, CommonModule, AuthModule, UsersModule, OrganizationsModule, HealthModule, AiModule,
    ObservabilityModule, FilesModule, RealtimeModule, SearchModule, NotificationsModule,
    CustomersModule, LeadsModule, SurveysModule, QuotationsModule, ProjectsModule, SitesModule, InventoryModule, DocumentsModule, DevicesModule, ConnectorsModule, TelemetryModule, MonitoringModule, AlertsModule, TicketsModule, TechniciansModule, MaintenanceModule, ReportsModule,
    OnboardingModule, LogsModule, BrowserTelemetryModule, SupportModule, DemoScenarioModule,
  ],
})
export class AppModule {}
