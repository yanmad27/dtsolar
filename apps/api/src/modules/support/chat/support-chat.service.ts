import { Injectable } from '@nestjs/common';
import type { SupportChatRequest, SupportChatResponse } from '@dt/shared';
import { cannedReply } from '../ai/canned-support-assistant';
import { SupportAssistant } from '../ai/support-assistant';
import { ChatRateLimiter } from './chat-rate-limiter';

@Injectable()
export class SupportChatService {
  constructor(private readonly limiter: ChatRateLimiter, private readonly assistant: SupportAssistant) {}

  async chat(orgId: string, userId: string, req: SupportChatRequest): Promise<SupportChatResponse> {
    const quota = await this.limiter.consume(orgId, userId); // 429 (user/org) before any LLM call
    const last = req.messages[req.messages.length - 1];
    if (last?.role !== 'user') return { reply: 'Bạn hãy nhập câu hỏi để mình hỗ trợ.', mode: 'canned', suggestReport: false };
    if (quota === 'canned') return cannedReply(req); // global cap / Redis down: degrade, never 429 every tenant
    const release = await this.limiter.acquire(orgId, userId);
    try { return await this.assistant.reply(req); } finally { await release(); }
  }
}
