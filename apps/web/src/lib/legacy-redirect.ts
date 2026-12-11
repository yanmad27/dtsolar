/** Pure logic for the legacy-host redirect (used by src/middleware.ts). */

/** First value of a forwarded list, lowercased, port stripped. Malformed (unterminated "[") gives "". */
export function normalizeHost(raw: string | null | undefined): string {
  const first = (raw ?? '').split(',')[0].trim().toLowerCase();
  if (first.startsWith('[')) {
    const end = first.indexOf(']');
    return end === -1 ? '' : first.slice(0, end + 1); // [::1]:3000
  }
  return first.replace(/:\d+$/, '');
}

/** x-forwarded-host, falling back to host when it is absent or empty. */
export function pickHost(forwardedHost: string | null | undefined, host: string | null | undefined): string {
  return forwardedHost?.trim() ? forwardedHost : (host ?? '');
}

export type LegacyRedirect = { location: string; status: 301 | 308 };

/**
 * Redirect when `rawHost` exactly matches one of the comma-separated `redirectFromHosts`, else null.
 * Both env values must be set. Path, query and trailing slash are kept as given. 301 for GET/HEAD, 308 otherwise
 * (keeps the method and body). Never redirects when the canonical host is the request host or is itself listed
 * as a legacy host (loop guard).
 */
export function legacyRedirect(
  rawHost: string | null | undefined,
  redirectFromHosts: string | undefined,
  canonicalOrigin: string | undefined,
  pathname: string,
  search: string,
  method = 'GET',
): LegacyRedirect | null {
  const hosts = (redirectFromHosts ?? '').split(',').map((h) => normalizeHost(h)).filter(Boolean);
  const origin = (canonicalOrigin ?? '').trim().replace(/\/+$/, '');
  if (!hosts.length || !origin) return null;
  let canonicalHost: string;
  try {
    canonicalHost = normalizeHost(new URL(origin).host);
  } catch {
    return null;
  }
  const host = normalizeHost(rawHost);
  if (!host || !hosts.includes(host)) return null;
  if (canonicalHost === host || hosts.includes(canonicalHost)) return null;
  const m = method.toUpperCase();
  return { location: origin + pathname + search, status: m === 'GET' || m === 'HEAD' ? 301 : 308 };
}
