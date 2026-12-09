import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module';
import { TelemetryModule } from '../telemetry/telemetry.module';
import { SitesModule } from '../sites/sites.module';
import { AlertsModule } from '../alerts/alerts.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({ imports: [AlertsModule, CustomersModule, SitesModule, TelemetryModule], controllers: [DashboardController], providers: [DashboardService] })
export class ReportsModule {}
