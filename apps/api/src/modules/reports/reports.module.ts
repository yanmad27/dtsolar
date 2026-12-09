import { Module } from '@nestjs/common';
import { DemoModule } from '../../demo/demo.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({ imports: [DemoModule], controllers: [DashboardController], providers: [DashboardService] })
export class ReportsModule {}
