/** Query values can carry tokens/OAuth codes: keep the parameter names only. */
export const redactQuery = (q: string): string => q.split('&').filter(Boolean).map((kv) => `${kv.split('=')[0]}=[redacted]`).join('&');

/** `/a/b?x=1#frag` or `http://h/a?x=1` -> same shape with redacted query values and no fragment. */
export function redactUrl(url: string): string {
  const noFrag = url.split('#')[0];
  const i = noFrag.indexOf('?');
  return i < 0 ? noFrag : `${noFrag.slice(0, i)}?${redactQuery(noFrag.slice(i + 1))}`;
}

const URL_KEYS = ['http.target', 'http.url', 'url.full'] as const;

/**
 * Sanitizes URL-carrying span attributes under both the stable (`url.query`) and the old (`http.target`, `http.url`) semantic
 * conventions, whichever the SDK emitted (OTEL_SEMCONV_STABILITY_OPT_IN can switch them). Only existing keys are rewritten.
 */
export function redactUrlAttributes(attrs: Record<string, unknown> | undefined, query: string | undefined, set: (k: string, v: string) => void): void {
  if (query) set('url.query', redactQuery(query));
  for (const k of URL_KEYS) {
    const v = attrs?.[k];
    if (typeof v === 'string' && v.includes('?')) set(k, redactUrl(v));
  }
}
