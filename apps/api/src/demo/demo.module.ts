import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { DemoController } from './demo.controller';
import { DemoService } from './demo.service';

@Module({ imports: [AiModule], controllers: [DemoController], providers: [DemoService], exports: [DemoService] })
export class DemoModule {}
