import { Module } from '@nestjs/common';
import { IntegrationsDataModule } from '../integrations/integrations.module';
import { CustomersModule } from '../customers/customers.module';
import { TelemetryModule } from '../telemetry/telemetry.module';
import { SitesModule } from '../sites/sites.module';
import { AlertsModule } from '../alerts/alerts.module';
import { TicketsModule } from '../tickets/tickets.module';
import { DemoSummariesModule } from '../demo-summaries/demo-summaries.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { ImpactController } from './impact.controller';
import { ImpactService } from './impact.service';

@Module({ imports: [IntegrationsDataModule, AlertsModule, TicketsModule, CustomersModule, SitesModule, TelemetryModule, DemoSummariesModule], controllers: [DashboardController, ImpactController], providers: [DashboardService, ImpactService] })
export class ReportsModule {}
