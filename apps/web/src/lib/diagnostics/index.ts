import type { ClientEvent } from '@dt/shared';
import { clear, snapshot } from './buffer';
import { installDiagnostics } from './capture';
import { getSessionId } from './ids';

// Installed at import time (not in an effect) so the session-restore refresh is traced too. Idempotent; SSR-safe.
installDiagnostics();

export { getSessionId };
export { recordRoute, installDiagnostics } from './capture';

/** Redacted copy of the in-memory rolling buffer (≤400 events / 150 kB). */
export const getDiagnosticsSnapshot = (): ClientEvent[] => snapshot();
export const clearDiagnostics = (): void => clear();
