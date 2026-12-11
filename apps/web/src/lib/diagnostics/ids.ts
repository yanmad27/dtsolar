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
