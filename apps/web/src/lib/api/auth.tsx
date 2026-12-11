'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthResponse, LoginRequest, SignupRequest, UserDto } from '@dt/shared';
import { clearDiagnostics } from '@/lib/diagnostics';
import { api, bumpGeneration, hasSessionHint, refreshSession, setAccessToken, subscribeSession } from './client';

type Status = 'loading' | 'authed' | 'anon' | 'error';
interface AuthCtx {
  status: Status;
  user: UserDto | null;
  login: (b: LoginRequest) => Promise<void>;
  signup: (b: SignupRequest) => Promise<void>;
  logout: () => Promise<void>;
  /** Retry the session restore after status === 'error'. */
  retry: () => void;
}
const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<UserDto | null>(null);
  const qc = useQueryClient();

  const lastUserId = useRef<string | null>(null);

  const apply = useCallback((r: AuthResponse | null, transient = false) => {
    if (transient) { setStatus((s) => (s === 'authed' ? s : 'error')); return; } // not logged out: keep user/queries
    // Diagnostics belong to one user: drop them on any anonymous transition and when a different user signs in.
    if (!r) clearDiagnostics();
    else {
      if (lastUserId.current !== null && lastUserId.current !== r.user.id) clearDiagnostics();
      lastUserId.current = r.user.id;
    }
    setUser(r?.user ?? null);
    setStatus(r ? 'authed' : 'anon');
    if (!r) qc.clear();
  }, [qc]);

  useEffect(() => {
    subscribeSession(apply);
    // Restore the session from the httpOnly cookie on app load; anonymous visitors (no hint) skip the probe, so no console 401.
    if (hasSessionHint()) void refreshSession(); else apply(null);
    return () => subscribeSession(null);
  }, [apply]);

  const login = useCallback(async (b: LoginRequest) => {
    const r = await api<AuthResponse>('/auth/login', { method: 'POST', body: JSON.stringify(b) });
    bumpGeneration();
    setAccessToken(r.accessToken);
    apply(r);
  }, [apply]);

  const signup = useCallback(async (b: SignupRequest) => {
    const r = await api<AuthResponse>('/auth/signup', { method: 'POST', body: JSON.stringify(b) });
    bumpGeneration();
    setAccessToken(r.accessToken);
    apply(r);
  }, [apply]);

  const logout = useCallback(async () => {
    bumpGeneration();
    try { await api<void>('/auth/logout', { method: 'POST' }); } catch { /* clear locally anyway */ }
    setAccessToken(null);
    apply(null);
  }, [apply]);

  const retry = useCallback(() => { setStatus('loading'); void refreshSession(); }, []);

  const value = useMemo(() => ({ status, user, login, signup, logout, retry }), [status, user, login, signup, logout, retry]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
