'use client';
import type { ReactNode } from 'react';

/** Owned by W1: installs the client diagnostics buffer and trace headers. Pass-through until W1 lands; mounted in Providers inside AuthProvider. */
export function DiagnosticsProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
