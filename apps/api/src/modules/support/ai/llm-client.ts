import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../../../config/config.module';
import type { AppEnv } from '../../../config/env';
import { tracedFetch } from '../../../observability/outbound';

export interface LlmMessage { role: 'system' | 'user' | 'assistant'; content: string }
export interface LlmRequest {
  messages: LlmMessage[];
  maxTokens: number;
  timeoutMs: number;
  /** Extra attempts after a network error, timeout, 429 or 5xx. */
  retries: number;
  /** Strict structured output (`response_format: json_schema`). */
  jsonSchema?: { name: string; schema: Record<string, unknown> };
}
const MAX_RESPONSE_BYTES = 256 * 1024;
export interface LlmResult { text: string; finishReason: string }

/** Carries only the class of failure and the HTTP status: never the key, headers, prompt or response body. */
export class LlmError extends Error {
  constructor(readonly kind: 'http' | 'timeout' | 'network' | 'invalid', readonly status?: number) {
    super(`llm ${kind}${status ? ` ${status}` : ''}`);
    this.name = 'LlmError';
  }
}

/** The one place that talks to the OpenAI-compatible endpoint (`POST {LLM_BASE_URL}/v1/chat/completions`). Disabled without base URL + key (canned/template mode). */
@Injectable()
export class LlmClient {
  constructor(@Inject(APP_ENV) private readonly env: AppEnv) {}

  get model(): string { return this.env.support.model; }
  get enabled(): boolean { return !!(this.env.support.llmBaseUrl && this.env.support.llmApiKey); }

  async complete(req: LlmRequest): Promise<LlmResult> {
    const { llmBaseUrl, llmApiKey } = this.env.support;
    if (!llmBaseUrl || !llmApiKey) throw new LlmError('invalid');
    const body = JSON.stringify({
      model: this.model,
      messages: req.messages,
      max_completion_tokens: req.maxTokens,
      ...(req.jsonSchema ? { response_format: { type: 'json_schema', json_schema: { name: req.jsonSchema.name, strict: true, schema: req.jsonSchema.schema } } } : {}),
    });
    const url = `${llmBaseUrl.replace(/\/+$/, '')}/v1/chat/completions`;
    let last: LlmError = new LlmError('network');
    for (let attempt = 0; attempt <= req.retries; attempt++) {
      try {
        return await this.once(url, llmApiKey, body, req.timeoutMs, attempt);
      } catch (e) {
        last = e instanceof LlmError ? e : new LlmError('network');
        const retryable = last.kind === 'timeout' || last.kind === 'network' || (last.kind === 'http' && (last.status === 429 || (last.status ?? 0) >= 500));
        if (!retryable) break;
      }
    }
    throw last;
  }

  private async once(url: string, key: string, body: string, timeoutMs: number, attempt = 0): Promise<LlmResult> {
    let res: Response;
    try {
      res = await tracedFetch({ target: 'llm', pathTemplate: '/v1/chat/completions', attempt }, url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body, signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
    } catch (e) {
      throw new LlmError((e as Error).name === 'TimeoutError' || (e as Error).name === 'AbortError' ? 'timeout' : 'network');
    }
    if (!res.ok) { await res.body?.cancel().catch(() => undefined); throw new LlmError('http', res.status); }
    try {
      const json = JSON.parse(await readCapped(res)) as { choices?: { message?: { content?: unknown; refusal?: unknown }; finish_reason?: unknown }[] };
      const c = json.choices?.[0];
      const text = typeof c?.message?.content === 'string' ? c.message.content : '';
      const finishReason = c?.message?.refusal ? 'refusal' : typeof c?.finish_reason === 'string' ? c.finish_reason : '';
      return { text, finishReason };
    } catch (e) {
      throw e instanceof LlmError ? e : new LlmError((e as Error).name === 'TimeoutError' ? 'timeout' : 'invalid');
    }
  }
}

/** Streams the body and aborts above MAX_RESPONSE_BYTES. */
async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) throw new LlmError('invalid');
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) { await reader.cancel().catch(() => undefined); throw new LlmError('invalid'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
