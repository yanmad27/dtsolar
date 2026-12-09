'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AuthResponse, LoginRequest, SignupRequest, UserDto } from '@dt/shared';
import { api, bumpGeneration, refreshSession, setAccessToken, subscribeSession } from './client';

type Status = 'loading' | 'authed' | 'anon';
interface AuthCtx {
  status: Status;
  user: UserDto | null;
  login: (b: LoginRequest) => Promise<void>;
  signup: (b: SignupRequest) => Promise<void>;
  logout: () => Promise<void>;
}
const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<UserDto | null>(null);
  const qc = useQueryClient();

  const apply = useCallback((r: AuthResponse | null) => {
    setUser(r?.user ?? null);
    setStatus(r ? 'authed' : 'anon');
    if (!r) qc.clear();
  }, [qc]);

  useEffect(() => {
    subscribeSession(apply);
    void refreshSession(); // restore session from the httpOnly cookie on app load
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

  const value = useMemo(() => ({ status, user, login, signup, logout }), [status, user, login, signup, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
