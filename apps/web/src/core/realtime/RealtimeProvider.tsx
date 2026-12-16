'use client';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { RealtimeClient, type EventHandler } from './client';
import { invalidateForEvent, type InvalidationMap } from './invalidation';

interface Ctx { client: RealtimeClient; connected: boolean; /** Recovery gave up: realtime is off, REST keeps working. */ down: boolean }
const RealtimeCtx = createContext<Ctx | null>(null);

export interface RealtimeProviderProps {
  children: ReactNode;
  /** Extra event → query keys, merged with the core contract. */
  invalidations?: InvalidationMap;
  /** Connect only while true (authenticated). */
  enabled: boolean;
  /** Stable session identity (e.g. user id + login generation). NOT the token or user object: a refresh must not force a new socket. */
  sessionKey?: unknown;
  /** Recovery gave up: realtime is down. Informational only: do not log out. */
  onGiveUp?: () => void;
  /** Current in-memory access token (wired by the app from lib/api: core may not import it). */
  getToken?: () => string | null;
  /** Refresh the session after the server rejects the token or disconnects at expiry. */
  onUnauthorized?: () => void | Promise<unknown>;
  /** Test seam. */
  client?: RealtimeClient;
}

/**
 * Mount once inside AuthProvider + QueryClientProvider. Connects while `enabled`, reconnects when `sessionKey`
 * (the session identity, e.g. the user id; not the token) changes, disconnects on logout/unmount. Without a socket nothing else changes:
 * queries keep their normal refetch behaviour.
 */
export function RealtimeProvider({ children, invalidations, enabled, sessionKey, getToken, onUnauthorized, onGiveUp, client: injected }: RealtimeProviderProps) {
  const qc = useQueryClient();
  const extra = useRef(invalidations);
  extra.current = invalidations;
  const client = useMemo(
    () => injected ?? new RealtimeClient({ getToken: () => getToken?.() ?? null, onUnauthorized, onGiveUp }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one client per provider; callbacks are read lazily via closure
    [injected],
  );
  const [connected, setConnected] = useState(false);
  const [down, setDown] = useState(false);

  useEffect(() => client.onStatus(setConnected), [client]);
  useEffect(() => client.onDown(setDown), [client]);
  useEffect(() => client.onAnyEvent((_p, event) => invalidateForEvent(qc, event, extra.current)), [client, qc]);

  // Fresh recovery budget when `enabled` flips (login / logout) or the session identity changes (a new user must not inherit the old give-up). Never because the token changed.
  useEffect(() => { client.reset(); }, [client, enabled, sessionKey]);

  useEffect(() => {
    if (!enabled) return;
    client.reconnect();
    return () => client.disconnect();
  }, [client, enabled, sessionKey]);

  const value = useMemo(() => ({ client, connected, down }), [client, connected, down]);
  return <RealtimeCtx.Provider value={value}>{children}</RealtimeCtx.Provider>;
}

export function useRealtime(): Ctx {
  const v = useContext(RealtimeCtx);
  if (!v) throw new Error('useRealtime must be used inside RealtimeProvider');
  return v;
}

/** Subscribe to a server event for this org. The latest handler is always called; unsubscribed on unmount. */
export function useOrgEvent<T = unknown>(eventName: string, handler: (payload: T) => void): void {
  const { client } = useRealtime();
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const h: EventHandler = (p) => ref.current(p as T);
    return client.on(eventName, h);
  }, [client, eventName]);
}
