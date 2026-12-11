import type { SupportChatRequest, SupportChatResponse } from '@dt/shared';

export type SupportAssistantInput = SupportChatRequest;

/** Chat assistant behind an interface (mirrors RootCauseAnalyzer): controllers never call an LLM. */
export abstract class SupportAssistant {
  abstract reply(input: SupportAssistantInput): Promise<SupportChatResponse>;
}
