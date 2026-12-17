import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { context, SpanStatusCode, trace } from '@opentelemetry/api';
import { InMemorySpanExporter, SimpleSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';
import { Logger } from '@nestjs/common';
import { tracedFetch } from './outbound';
import { vendorGet, vendorForm, VendorError } from '../modules/integrations/vendor-http';
import { LlmClient } from '../modules/support/ai/llm-client';
import { GithubClient } from '../modules/support/reports/github.client';

const SECRETS = ['SECRET-TOKEN-xyz', 'planted-prompt-text', 'planted-query-secret', 'planted-body-secret'];
const exporter = new InMemorySpanExporter();
let lines: string[];
const realFetch = globalThis.fetch;

beforeAll(() => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] }));
});
afterAll(() => { trace.disable(); context.disable(); globalThis.fetch = realFetch; });
beforeEach(() => {
  exporter.reset(); lines = [];
  for (const m of ['log', 'warn'] as const) jest.spyOn(Logger.prototype, m).mockImplementation(((...a: unknown[]) => { lines.push(JSON.stringify(a)); }) as never);
});
afterEach(() => jest.restoreAllMocks());

const mockFetch = (res: () => Response | Promise<Response>) => { globalThis.fetch = jest.fn(async () => res()) as never; };
const dump = () => JSON.stringify(exporter.getFinishedSpans().map((s) => ({ n: s.name, a: s.attributes, s: s.status }))) + lines.join('\n');
const expectClean = () => { const d = dump(); for (const s of SECRETS) expect(d).not.toContain(s); expect(d).not.toContain('?'); };

describe('tracedFetch', () => {
  it('vendor GET: span + one log line, no query/header/token', async () => {
    mockFetch(() => new Response(JSON.stringify({ code: 10000 }), { status: 200 }));
    await vendorGet('https://openapi.solaxcloud.com/openapi/v2/plant/12345/x', { q: 'planted-query-secret' }, { Authorization: 'bearer SECRET-TOKEN-xyz' });
    const [s] = exporter.getFinishedSpans();
    expect(s.kind).toBe(2);
    expect(s.attributes).toMatchObject({ 'peer.service': 'vendor', 'http.request.method': 'GET', 'url.template': '/openapi/v2/plant/:n/x', 'server.address': 'openapi.solaxcloud.com', 'http.response.status_code': 200, 'outbound.attempt': 1 });
    expect(lines).toHaveLength(1);
    expectClean();
  });

  it('vendor form POST (token exchange): body secret absent; failure keeps error and marks span ERROR', async () => {
    mockFetch(() => new Response('{}', { status: 500 }));
    await expect(vendorForm('https://v.example/oauth/token', { client_secret: 'planted-body-secret' }, { Authorization: 'basic SECRET-TOKEN-xyz' })).rejects.toThrow(new VendorError('API hãng trả HTTP 500'));
    const [s] = exporter.getFinishedSpans();
    expect(s.status.code).toBe(SpanStatusCode.ERROR);
    expect(s.attributes['error.type']).toBe('HTTP_500');
    expect(lines).toHaveLength(1);
    expectClean();
  });

  it('network failure / timeout rethrows the same error and marks span ERROR', async () => {
    const err = Object.assign(new Error('boom planted-query-secret'), { name: 'TimeoutError' });
    mockFetch(() => { throw err; });
    await expect(tracedFetch({ target: 'x' }, 'https://h.example/a?planted-query-secret=1', {})).rejects.toBe(err);
    const [s] = exporter.getFinishedSpans();
    expect(s.status.code).toBe(SpanStatusCode.ERROR);
    expect(s.attributes['error.type']).toBe('TimeoutError');
    expectClean();
  });

  it('LLM: one span per attempt with attempt number; prompt/key absent', async () => {
    let n = 0;
    mockFetch(() => (++n === 1 ? new Response('', { status: 503 }) : new Response(JSON.stringify({ choices: [{ message: { content: 'planted-prompt-text' }, finish_reason: 'stop' }] }), { status: 200 })));
    const env = { support: { llmBaseUrl: 'https://llm.example/', llmApiKey: 'SECRET-TOKEN-xyz', model: 'm' } } as never;
    await new LlmClient(env).complete({ messages: [{ role: 'user', content: 'planted-prompt-text' }], maxTokens: 5, timeoutMs: 1000, retries: 1 } as never);
    const spans = exporter.getFinishedSpans();
    expect(spans.map((s) => s.attributes['outbound.attempt'])).toEqual([1, 2]);
    expect(spans[0].status.code).toBe(SpanStatusCode.ERROR);
    expect(spans[1].attributes).toMatchObject({ 'peer.service': 'llm', 'url.template': '/v1/chat/completions' });
    expect(lines).toHaveLength(2);
    expectClean();
  });

  it('GitHub (PAT and App token exchange): template only, token absent', async () => {
    mockFetch(() => new Response(JSON.stringify({ token: 'SECRET-TOKEN-xyz', expires_at: new Date(Date.now() + 3.6e6).toISOString(), number: 7 }), { status: 200 }));
    const env = { support: { githubApiUrl: 'https://api.github.com', githubToken: 'SECRET-TOKEN-xyz', githubRepo: 'o/r' } } as never;
    const client = new GithubClient(env, { mode: 'pat', getAuthHeader: async () => 'Bearer SECRET-TOKEN-xyz', isConfigured: () => true } as never);
    await (client as unknown as { call(m: string, p: string, b?: unknown): Promise<unknown> }).call('POST', '/repos/o/r/issues/42/comments?x=planted-query-secret', { body: 'planted-body-secret' });
    const [s] = exporter.getFinishedSpans();
    expect(s.attributes).toMatchObject({ 'peer.service': 'github', 'url.template': '/repos/o/r/issues/:n/comments', 'server.address': 'api.github.com' });
    expectClean();
  });
});
