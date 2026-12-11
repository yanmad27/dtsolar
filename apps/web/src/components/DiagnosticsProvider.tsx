'use client';
import { useEffect, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { installDiagnostics, recordRoute } from '@/lib/diagnostics';

/** Installs the client diagnostics buffer (idempotent) and records route changes. Capture itself starts at import of lib/diagnostics. */
export function DiagnosticsProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  useEffect(() => { installDiagnostics(); }, []);
  useEffect(() => { if (pathname) recordRoute(pathname); }, [pathname]);
  return <>{children}</>;
}
