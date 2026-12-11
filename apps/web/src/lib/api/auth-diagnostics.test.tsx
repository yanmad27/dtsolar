// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './auth';
import { setAccessToken } from './client';
import { getDiagnosticsSnapshot, recordRoute } from '@/lib/diagnostics';

let auth!: ReturnType<typeof useAuth>;
const Probe = () => { auth = useAuth(); return <p>{auth.status}</p>; };
const mount = () => render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Probe /></AuthProvider></QueryClientProvider>);
const authRes = (id: string) => new Response(JSON.stringify({ accessToken: `t${id}`, expiresIn: 900, user: { id } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const marks = () => getDiagnosticsSnapshot().filter((e) => e.type === 'route');

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, get length() { return m.size; } };
}
beforeEach(() => { vi.stubGlobal('localStorage', memoryStorage()); setAccessToken(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('AuthProvider clears diagnostics', () => {
  it('on refresh failure (anonymous transition)', async () => {
    setAccessToken('old');
    recordRoute('/before');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    mount();
    await waitFor(() => expect(screen.getByText('anon')).toBeTruthy());
    expect(marks()).toHaveLength(0);
  });

  it('on login as a different user, but not for the same user', async () => {
    let id = '1';
    vi.stubGlobal('fetch', vi.fn(async () => authRes(id)));
    mount();
    await waitFor(() => expect(screen.getByText('anon')).toBeTruthy());
    await act(async () => { await auth.login({ organization: 'o', email: 'a', password: 'p' } as never); });
    recordRoute('/u1');
    await act(async () => { await auth.login({ organization: 'o', email: 'a', password: 'p' } as never); });
    expect(marks()).toHaveLength(1);
    id = '2';
    await act(async () => { await auth.login({ organization: 'o', email: 'b', password: 'p' } as never); });
    expect(marks()).toHaveLength(0);
  });
});
