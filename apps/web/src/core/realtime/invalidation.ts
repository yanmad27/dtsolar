import type { QueryClient, QueryKey } from '@tanstack/react-query';

/** event name → query-key prefixes to invalidate (prefix match, like `invalidateQueries({ queryKey })`). */
export type InvalidationMap = Record<string, QueryKey[]>;

/**
 * Core contract. Keys are prefixes: ['tickets'] also refreshes ['tickets', filters]. Features extend this WITHOUT
 * editing core via `registerInvalidations()` (module scope) or `<RealtimeProvider invalidations={...}>`.
 */
export const defaultInvalidations: InvalidationMap = {
  'ticket.created': [['tickets'], ['ticket-summary'], ['dashboard']],
  'ticket.updated': [['tickets'], ['ticket'], ['ticket-summary'], ['dashboard']],
  'ticket.status_changed': [['tickets'], ['ticket'], ['ticket-summary'], ['dashboard']],
  'alert.updated': [['alerts'], ['alert'], ['alert-analyses'], ['dashboard']],
};

const registry: InvalidationMap = Object.create(null);
const own = (m: InvalidationMap | undefined, k: string): QueryKey[] => (m && Object.hasOwn(m, k) ? m[k] : []);

/** Adds keys for an event (merged with defaults and earlier registrations). Returns an unregister function. */
export function registerInvalidations(map: InvalidationMap): () => void {
  for (const [ev, keys] of Object.entries(map)) registry[ev] = [...own(registry, ev), ...keys];
  return () => {
    for (const [ev, keys] of Object.entries(map)) {
      registry[ev] = own(registry, ev).filter((k) => !keys.includes(k));
      if (!registry[ev].length) delete registry[ev];
    }
  };
}

export function keysForEvent(event: string, extra?: InvalidationMap): QueryKey[] {
  return [...own(defaultInvalidations, event), ...own(registry, event), ...own(extra, event)];
}

export function invalidateForEvent(qc: QueryClient, event: string, extra?: InvalidationMap): void {
  for (const queryKey of keysForEvent(event, extra)) void qc.invalidateQueries({ queryKey });
}
