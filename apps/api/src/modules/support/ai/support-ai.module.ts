import { Module } from '@nestjs/common';
import { APP_ENV } from '../../../config/config.module';
import type { AppEnv } from '../../../config/env';
import { AnthropicClientFactory } from './anthropic-client.factory';
import { BugSummarizer } from './bug-summarizer';
import { CannedSupportAssistant } from './canned-support-assistant';
import { ClaudeBugSummarizer } from './claude-bug-summarizer';
import { ClaudeSupportAssistant } from './claude-support-assistant';
import { SupportAssistant } from './support-assistant';
import { TemplateBugSummarizer } from './template-bug-summarizer';

/** Import this module to inject `SupportAssistant` / `BugSummarizer` / `AnthropicClientFactory`. Claude* with a key, canned/template without (and as the runtime fallback). */
@Module({
  providers: [
    AnthropicClientFactory, CannedSupportAssistant, ClaudeSupportAssistant, ClaudeBugSummarizer, TemplateBugSummarizer,
    { provide: SupportAssistant, inject: [APP_ENV, ClaudeSupportAssistant, CannedSupportAssistant], useFactory: (e: AppEnv, c: ClaudeSupportAssistant, k: CannedSupportAssistant) => (e.support.anthropicApiKey ? c : k) },
    { provide: BugSummarizer, inject: [APP_ENV, ClaudeBugSummarizer, TemplateBugSummarizer], useFactory: (e: AppEnv, c: ClaudeBugSummarizer, t: TemplateBugSummarizer) => (e.support.anthropicApiKey ? c : t) },
  ],
  exports: [SupportAssistant, BugSummarizer, AnthropicClientFactory],
})
export class SupportAiModule {}
