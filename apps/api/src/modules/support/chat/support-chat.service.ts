import { Injectable } from '@nestjs/common';
import type { SupportChatRequest, SupportChatResponse } from '@dt/shared';
import { SupportAssistant } from '../ai/support-assistant';
import { ChatRateLimiter } from './chat-rate-limiter';

@Injectable()
export class SupportChatService {
  constructor(private readonly limiter: ChatRateLimiter, private readonly assistant: SupportAssistant) {}

  async chat(orgId: string, userId: string, req: SupportChatRequest): Promise<SupportChatResponse> {
    this.limiter.consume(orgId, userId); // 429 before any LLM call
    const last = req.messages[req.messages.length - 1];
    if (last?.role !== 'user') return { reply: 'Bạn hãy nhập câu hỏi để mình hỗ trợ.', mode: 'canned', suggestReport: false };
    return this.assistant.reply(req);
  }
}
