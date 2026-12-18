/** Which requests/spans are traced. Pure (no OpenTelemetry import) so it is unit-testable and cheap. */
export const PROXIED = /^\/api(\/|\?|$)/;
const HEALTH = /^\/api\/v1\/health(\/|\?|$)/;
const STATIC = /^\/(_next\/(static|image)(\/|\?|$)|favicon\.ico(\?|$)|socket\.io(\/|\?|$))/;
/** Public files (images, fonts, maps…): a file extension on a non-/api path. Pages and RSC requests have none. */
const FILE = /^\/(?!api\/)[^?#]*\.[a-z0-9]{2,5}(\?|$)/i;

/** True for static assets, public files, socket.io and health checks: no span, no log line. */
export const IGNORED = (url: string): boolean => STATIC.test(url) || HEALTH.test(url) || FILE.test(url);

/** Span-level twin for Next's own spans (named like `GET /_next/static/x.js`, URL in `http.target`/`url.path`). */
export function isUntracedSpan(name: string, attrs: Record<string, unknown> | undefined): boolean {
  const cands: string[] = [name.split(' ').slice(1).join(' ')];
  for (const k of ['http.target', 'url.path', 'http.url', 'url.full', 'next.route']) {
    const v = attrs?.[k];
    if (typeof v === 'string') cands.push(v.replace(/^https?:\/\/[^/]+/, ''));
  }
  return cands.some((c) => c.startsWith('/') && IGNORED(c));
}
