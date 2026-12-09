// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './auth';
import { hasSessionHint, setAccessToken } from './client';

const Probe = () => <p>{useAuth().status}</p>;
const mount = () => render(<QueryClientProvider client={new QueryClient()}><AuthProvider><Probe /></AuthProvider></QueryClientProvider>);

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, get length() { return m.size; } };
}
beforeEach(() => { vi.stubGlobal('localStorage', memoryStorage()); setAccessToken(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('session hint (#155)', () => {
  it('missing hint → no /auth/refresh call → anonymous (documented limit: a live cookie without the flag logs in again)', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    mount();
    await waitFor(() => expect(screen.getByText('anon')).toBeTruthy());
    expect(f).not.toHaveBeenCalled();
  });
  it('returning user (hint set): restores the session through /auth/refresh', async () => {
    setAccessToken('old'); // sets the hint
    const f = vi.fn(async () => new Response(JSON.stringify({ accessToken: 'new', expiresIn: 900, user: { id: '1' } }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', f);
    mount();
    await waitFor(() => expect(screen.getByText('authed')).toBeTruthy());
    expect(f).toHaveBeenCalledTimes(1);
    expect(hasSessionHint()).toBe(true);
  });
  it('a dead session (refresh 401) clears the hint, so the next visit probes nothing', async () => {
    setAccessToken('old');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    mount();
    await waitFor(() => expect(screen.getByText('anon')).toBeTruthy());
    expect(hasSessionHint()).toBe(false);
  });
  it('logout (token cleared) removes the hint', () => {
    setAccessToken('t');
    expect(hasSessionHint()).toBe(true);
    setAccessToken(null);
    expect(hasSessionHint()).toBe(false);
  });
});
