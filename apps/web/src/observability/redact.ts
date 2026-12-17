// Copy of apps/api/src/observability/redact.ts (apps/web cannot import apps/api).
/** Query values can carry tokens/OAuth codes: keep the parameter names only. */
export const redactQuery = (q: string): string => q.split('&').filter(Boolean).map((kv) => `${kv.split('=')[0]}=[redacted]`).join('&');

/** Client address / user agent: personal data that must not reach the trace store. */
export const PII_ATTRS = ['http.client_ip', 'client.address', 'net.peer.ip', 'net.sock.peer.addr', 'network.peer.address', 'http.user_agent', 'user_agent.original'];

/** Any `?a=b&c=d` inside a string: keeps parameter names, masks values (fragment dropped). Covers `next.span_name` ("GET /x?y=1") and similar. */
const QUERY_IN_TEXT = /\?([^\s#"']*=[^\s#"']*)(#\S*)?/g;
export const redactQueriesInText = (v: string): string => (v.includes('?') ? v.replace(QUERY_IN_TEXT, (_m, q: string) => `?${redactQuery(q)}`) : v);

/**
 * Rewrites a span's attributes in place: `url.query` reduced to names, a query in ANY string attribute masked (so Next's own
 * `next.*` / `http.*` attrs are covered whatever their key), and client IP / user agent removed. Used on EVERY ended span,
 * whatever the outcome (success, upstream error, abort).
 */
export function sanitizeAttributes(attrs: Record<string, unknown> | undefined): void {
  if (!attrs) return;
  for (const k of PII_ATTRS) delete attrs[k];
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'string') attrs[k] = k === 'url.query' ? redactQuery(v.replace(/^\?/, '')) : redactQueriesInText(v);
    else if (Array.isArray(v)) attrs[k] = v.map((x) => (typeof x === 'string' ? redactQueriesInText(x) : x));
  }
}

/** Next names its spans `GET /login?next=x` (method + raw URL): keep the path only. */
export const sanitizeSpanName = (name: string): string => (name.includes('?') ? name.split('?')[0] : name);
