// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const pushed: Record<string, unknown>[] = [];
vi.mock('./buffer', async (orig) => ({ ...(await orig<typeof import('./buffer')>()), pushEvent: (e: Record<string, unknown>) => { pushed.push(e); } }));

import { installDiagnostics, uninstallDiagnostics } from './capture';

const realFetch = window.fetch;
beforeEach(() => { pushed.length = 0; uninstallDiagnostics(); });
afterEach(() => { uninstallDiagnostics(); window.fetch = realFetch; });

describe('otelTraceId on net events', () => {
  it('equals the trace id of the traceparent sent, on success and on failure', async () => {
    const sent: string[] = [];
    window.fetch = (async (_i: RequestInfo | URL, init?: RequestInit) => {
      sent.push(new Headers(init?.headers).get('traceparent')!);
      if (sent.length === 2) throw new TypeError('down');
      return new Response('{}');
    }) as typeof fetch;
    installDiagnostics();
    await window.fetch('/api/v1/a');
    await window.fetch('/api/v1/b').catch(() => undefined);
    expect(pushed.map((e) => e.otelTraceId)).toEqual(sent.map((t) => t.split('-')[1]));
    expect(pushed[1]).toMatchObject({ status: 0 });
  });
});
