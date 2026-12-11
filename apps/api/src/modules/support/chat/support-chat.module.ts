import { Module } from '@nestjs/common';
import { SupportAiModule } from '../ai/support-ai.module';
import { ChatRateLimiter } from './chat-rate-limiter';
import { SupportChatController } from './support-chat.controller';
import { SupportChatService } from './support-chat.service';

/** Owned by H1: POST /support/chat (controller → service → SupportAssistant). */
@Module({
  imports: [SupportAiModule],
  controllers: [SupportChatController],
  providers: [ChatRateLimiter, SupportChatService],
  exports: [SupportAiModule],
})
export class SupportChatModule {}
