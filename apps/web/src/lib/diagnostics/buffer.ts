import { redactValue, SUPPORT_REPORT_MAX_CLIENT_EVENTS } from '@dt/shared';
import type { ClientEvent } from '@dt/shared';

export const MAX_EVENTS = SUPPORT_REPORT_MAX_CLIENT_EVENTS;
export const MAX_BYTES = 150 * 1024;

const enc = new TextEncoder();
interface Entry { ev: ClientEvent; size: number }
let ring: Entry[] = [];
let bytes = 0;
let pendingFlush: (() => void) | null = null;

/** Capture module registers a flusher for the open mouse window so a snapshot includes it. */
export const setPendingFlush = (fn: (() => void) | null) => { pendingFlush = fn; };

export function pushEvent(ev: ClientEvent): void {
  let size: number;
  try { size = enc.encode(JSON.stringify(ev)).length; } catch { return; }
  ring.push({ ev, size });
  bytes += size;
  while (ring.length > MAX_EVENTS || (bytes > MAX_BYTES && ring.length > 1)) bytes -= ring.shift()!.size;
}

/** Redacted copy of the buffer (oldest first). Redaction happens here, never trusting what was stored. */
export function snapshot(): ClientEvent[] {
  pendingFlush?.();
  return ring.map((e) => redactValue(e.ev) as ClientEvent); // per event: redactValue caps arrays at 200
}

export function clear(): void {
  ring = [];
  bytes = 0;
}

export const stats = () => ({ count: ring.length, bytes });
