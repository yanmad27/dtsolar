'use client';
import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider, RealtimeProvider } from '@/core';
import { AuthProvider, useAuth } from '@/lib/api/auth';
import { DiagnosticsProvider } from '@/components/DiagnosticsProvider';
import { getAccessToken, refreshSession } from '@/lib/api/client';

/** Session wiring for core's RealtimeProvider (core may not import lib/api). The key is the user id: a token refresh must not recycle the socket (the auth callback re-reads the token on the next attempt). */
function Realtime({ children }: { children: ReactNode }) {
  const { status, user } = useAuth();
  return (
    <RealtimeProvider enabled={status === 'authed'} sessionKey={user?.id} getToken={getAccessToken} onUnauthorized={refreshSession}>
      {children}
    </RealtimeProvider>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } }));
  return (
    <QueryClientProvider client={client}>
      <AuthProvider><DiagnosticsProvider><Realtime><ToastProvider>{children}</ToastProvider></Realtime></DiagnosticsProvider></AuthProvider>
    </QueryClientProvider>
  );
}
