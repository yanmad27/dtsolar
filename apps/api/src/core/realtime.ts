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

/** Per-prefix channel: an API only relays events published by workers that share its queue prefix (same database). */
export const realtimeChannel = (queuePrefix: string): string => `${REALTIME_CHANNEL}:${queuePrefix}`;

export interface RealtimeBusMessage<K extends RealtimeEventName = RealtimeEventName> {
  organizationId: string;
  event: K;
  payload: RealtimeEventMap[K];
}

export const encodeBusMessage = <K extends RealtimeEventName>(m: RealtimeBusMessage<K>): string => JSON.stringify(m);

/** Socket.IO / Node reserved names: emitting these can throw or spoof lifecycle events. */
const RESERVED_EVENTS = new Set(['connect', 'connect_error', 'connection', 'disconnect', 'disconnecting', 'error', 'exception', 'newListener', 'removeListener']);
const EVENT_NAME_RE = /^[a-z][a-z0-9_.:-]{0,63}$/;
export const isValidEventName = (v: unknown): v is string => typeof v === 'string' && EVENT_NAME_RE.test(v) && !RESERVED_EVENTS.has(v);

/** Parses and validates a bus message (envelope shape, decimal org id, allow-listed event name); anything else is dropped (null). */
export function decodeBusMessage(raw: string): RealtimeBusMessage | null {
  try {
    const m = JSON.parse(raw) as Partial<RealtimeBusMessage> | null;
    if (!m || typeof m !== 'object' || Array.isArray(m) || !isDecimalId(m.organizationId) || !isValidEventName(m.event)) return null;
    return { organizationId: m.organizationId, event: m.event, payload: m.payload as never };
  } catch {
    return null;
  }
}
