const SID_KEY = 'dt.sid';
let memSid: string | null = null;

function rand(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`;
}

/** Fresh per API call. Matches the server regex ^[\w.:-]{8,64}$. */
export const newRequestId = (): string => rand();

/** Per-tab session label (untrusted by the server). Only the id is kept in sessionStorage. */
export function getSessionId(): string {
  if (memSid) return memSid;
  try {
    const s = sessionStorage.getItem(SID_KEY);
    if (s && /^[\w.:-]{8,64}$/.test(s)) return (memSid = s);
    memSid = rand();
    sessionStorage.setItem(SID_KEY, memSid);
  } catch {
    memSid ??= rand();
  }
  return memSid;
}

function hex(bytes: number): string {
  const b = new Uint8Array(bytes);
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  for (let i = 0; i < 4; i++) {
    if (c?.getRandomValues) c.getRandomValues(b); else for (let j = 0; j < bytes; j++) b[j] = Math.floor(Math.random() * 256);
    if (b.some((x) => x !== 0)) break; // all-zero ids are invalid in W3C trace context
  }
  if (!b.some((x) => x !== 0)) b[bytes - 1] = 1;
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

/** W3C `traceparent` for one API call (sampled flag set). The browser exports no spans: the id only links the Next/API spans and logs. */
export function newTraceparent(): { header: string; traceId: string; spanId: string } {
  const traceId = hex(16);
  const spanId = hex(8);
  return { header: `00-${traceId}-${spanId}-01`, traceId, spanId };
}
