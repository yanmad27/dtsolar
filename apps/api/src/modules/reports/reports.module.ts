import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module';
import { DemoModule } from '../../demo/demo.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({ imports: [DemoModule, CustomersModule], controllers: [DashboardController], providers: [DashboardService] })
export class ReportsModule {}
