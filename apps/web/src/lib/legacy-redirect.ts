/** Pure logic for the legacy-host 301 (used by src/middleware.ts). */

/** First value of a forwarded list, lowercased, port stripped. */
export function normalizeHost(raw: string | null | undefined): string {
  const first = (raw ?? '').split(',')[0].trim().toLowerCase();
  if (first.startsWith('[')) return first.slice(0, first.indexOf(']') + 1); // [::1]:3000
  return first.replace(/:\d+$/, '');
}

/**
 * Returns the redirect target when `rawHost` exactly matches one of the comma-separated `redirectFromHosts`,
 * else null. Both env values must be set. Path, query and trailing slash are kept as given.
 */
export function legacyRedirectTarget(
  rawHost: string | null | undefined,
  redirectFromHosts: string | undefined,
  canonicalOrigin: string | undefined,
  pathname: string,
  search: string,
): string | null {
  const hosts = (redirectFromHosts ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
  const origin = (canonicalOrigin ?? '').trim().replace(/\/+$/, '');
  if (!hosts.length || !origin) return null;
  const host = normalizeHost(rawHost);
  if (!host || !hosts.includes(host)) return null;
  return origin + pathname + search;
}
