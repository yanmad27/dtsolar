import { Module } from '@nestjs/common';
import { LlmClient } from './llm-client';
import { BugSummarizer } from './bug-summarizer';
import { CannedSupportAssistant } from './canned-support-assistant';
import { LlmBugSummarizer } from './llm-bug-summarizer';
import { LlmSupportAssistant } from './llm-support-assistant';
import { SupportAssistant } from './support-assistant';
import { TemplateBugSummarizer } from './template-bug-summarizer';

/** Import this module to inject `SupportAssistant` / `BugSummarizer` / `LlmClient`. Llm* with an endpoint + key, canned/template without (and as the runtime fallback). */
@Module({
  providers: [
    LlmClient, CannedSupportAssistant, LlmSupportAssistant, LlmBugSummarizer, TemplateBugSummarizer,
    { provide: SupportAssistant, inject: [LlmClient, LlmSupportAssistant, CannedSupportAssistant], useFactory: (l: LlmClient, a: LlmSupportAssistant, k: CannedSupportAssistant) => (l.enabled ? a : k) },
    { provide: BugSummarizer, inject: [LlmClient, LlmBugSummarizer, TemplateBugSummarizer], useFactory: (l: LlmClient, a: LlmBugSummarizer, t: TemplateBugSummarizer) => (l.enabled ? a : t) },
  ],
  exports: [SupportAssistant, BugSummarizer, LlmClient],
})
export class SupportAiModule {}
