import { isDecimalId } from './validators';

/**
 * Server → client events. Features declare theirs by module augmentation (type-only, no runtime cost):
 *   declare module '../../core/realtime' { interface RealtimeEventMap { 'ticket.updated': { id: string; status: string } } }
 */
export interface RealtimeEventMap {
  'realtime.ping': { message?: string };
}

/** Client → server socket messages (`@SubscribeMessage` handlers). Augment like RealtimeEventMap. */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RealtimeClientMessageMap {}

export type RealtimeEventName = keyof RealtimeEventMap & string;

/**
 * Emit an event to every connected socket of one organization. Inject this token in API *and* worker code:
 * the API binds it to a local socket.io emit, the worker to a Redis publish that the API relays (see RealtimeRelay).
 * `organizationId` must come from a verified JWT or a job payload that the API enqueued from one.
 */
export abstract class RealtimeEmitter {
  abstract emitToOrg<K extends RealtimeEventName>(organizationId: string, event: K, payload: RealtimeEventMap[K]): void | Promise<void>;
}

/** Redis pub/sub channel carrying worker → API realtime messages. */
export const REALTIME_CHANNEL = 'dt:realtime:org-events:v1';

export interface RealtimeBusMessage<K extends RealtimeEventName = RealtimeEventName> {
  organizationId: string;
  event: K;
  payload: RealtimeEventMap[K];
}

export const encodeBusMessage = <K extends RealtimeEventName>(m: RealtimeBusMessage<K>): string => JSON.stringify(m);

/** Parses and validates a bus message; anything malformed is dropped (null), never emitted. */
export function decodeBusMessage(raw: string): RealtimeBusMessage | null {
  try {
    const m = JSON.parse(raw) as Partial<RealtimeBusMessage>;
    if (!m || typeof m !== 'object' || !isDecimalId(m.organizationId) || typeof m.event !== 'string' || !m.event || m.event.length > 100) return null;
    return { organizationId: m.organizationId as string, event: m.event, payload: m.payload as never };
  } catch {
    return null;
  }
}
