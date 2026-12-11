import { Inject, Injectable } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { APP_ENV } from '../../../config/config.module';
import type { AppEnv } from '../../../config/env';

/** The one place for SDK construction: model, timeout and retries. Returns null without a key (canned/template mode). */
@Injectable()
export class AnthropicClientFactory {
  private client: Anthropic | null | undefined;
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  get model(): string { return this.env.support.model; }
  get enabled(): boolean { return !!this.env.support.anthropicApiKey; }

  get(): Anthropic | null {
    if (this.client !== undefined) return this.client;
    const apiKey = this.env.support.anthropicApiKey;
    this.client = apiKey ? new Anthropic({ apiKey, timeout: 20_000, maxRetries: 1 }) : null;
    return this.client;
  }
}
