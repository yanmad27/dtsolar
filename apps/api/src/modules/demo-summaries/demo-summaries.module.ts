import { Module } from '@nestjs/common';
import { Clock } from '../../core/clock';
import { DemoSummariesService } from './demo-summaries.service';

@Module({ providers: [DemoSummariesService, Clock], exports: [DemoSummariesService] })
export class DemoSummariesModule {}
