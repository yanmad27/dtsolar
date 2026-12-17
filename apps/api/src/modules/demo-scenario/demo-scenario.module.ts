import { Module } from '@nestjs/common';
import { AlertsModule } from '../alerts/alerts.module';
import { DemoScenarioController } from './demo-scenario.controller';
import { DemoScenarioService } from './demo-scenario.service';

@Module({ imports: [AlertsModule], controllers: [DemoScenarioController], providers: [DemoScenarioService] })
export class DemoScenarioModule {}
