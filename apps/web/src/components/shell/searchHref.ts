import type { SearchHit } from '@dt/shared';

export type SearchSection = 'customers' | 'sites' | 'devices' | 'tickets';

/** Only same-origin absolute paths are navigable ("/x", not "//host" or "https://..."). */
const hasUnsafeChar = (s: string) => [...s].some((c) => { const n = c.charCodeAt(0); return n <= 0x1f || n === 0x7f || c === '\\'; });

export function safeHref(href: unknown): string | null {
  if (typeof href !== 'string' || !href.startsWith('/') || href.startsWith('//') || hasUnsafeChar(href)) return null;
  try {
    const url = new URL(href, window.location.origin);
    if (url.origin !== window.location.origin || url.pathname.startsWith('//')) return null;
    const out = url.pathname + url.search + url.hash;
    return new URL(out, window.location.origin).origin === window.location.origin ? out : null;
  } catch { return null; }
}
export const isSafeHref = (href: unknown): href is string => safeHref(href) !== null;

/** Single place mapping an API hit to a web route (customers: `/customers/:id`, built by P04). Unsafe hrefs yield null. */
export function searchHitHref(_section: SearchSection, hit: SearchHit): string | null {
  return safeHref(hit.href);
}

export const SEARCH_SECTIONS: { key: SearchSection; title: string }[] = [
  { key: 'customers', title: 'Khách hàng' },
  { key: 'sites', title: 'Công trình' },
  { key: 'devices', title: 'Thiết bị' },
  { key: 'tickets', title: 'Phiếu bảo trì' },
];
