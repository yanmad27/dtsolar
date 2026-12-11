import { Module } from '@nestjs/common';
import { SupportChatModule } from './chat/support-chat.module';
import { SupportReportsModule } from './reports/support-reports.module';

/** Aggregates the support sub-modules; edited only by S0. */
@Module({ imports: [SupportChatModule, SupportReportsModule] })
export class SupportModule {}
