import { Clock } from '../../core/clock';
import { Module } from '@nestjs/common';
import { DemoSummariesModule } from '../demo-summaries/demo-summaries.module';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

@Module({ imports: [DemoSummariesModule], controllers: [CustomersController], providers: [CustomersService, Clock], exports: [CustomersService] })
export class CustomersModule {}
