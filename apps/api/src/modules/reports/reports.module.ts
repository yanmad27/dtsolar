import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module';
import { TelemetryModule } from '../telemetry/telemetry.module';
import { SitesModule } from '../sites/sites.module';
import { DemoModule } from '../../demo/demo.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({ imports: [DemoModule, CustomersModule, SitesModule, TelemetryModule], controllers: [DashboardController], providers: [DashboardService] })
export class ReportsModule {}
