/** Edge-safe (no node imports): shared by the page lib and middleware. Exact and case-sensitive. */
export const WEEK_RE = /^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$/;

/** Where an invalid `/reports/<segment>` request is rewritten: a path that is never prerendered, so Next answers its normal 404 page. */
export const REPORT_404_PATH = '/reports/-';

/**
 * Returns REPORT_404_PATH when `pathname` is `/reports/<one segment>` (optionally with a trailing slash) and the request is not
 * exactly the canonical `/reports/<valid week>`; otherwise null. `/reports` and deeper paths are never touched.
 * Next matches prerendered paths case-insensitively and tolerates a trailing slash, so this must run before routing.
 */
export function reportsNotFoundTarget(pathname: string): string | null {
  const m = /^\/reports\/([^/]+)(\/?)$/.exec(pathname);
  if (!m) return null;
  let seg: string;
  try { seg = decodeURIComponent(m[1]!); } catch { return REPORT_404_PATH; }
  if (pathname === REPORT_404_PATH) return null;
  return WEEK_RE.test(seg) && m[2] === '' ? null : REPORT_404_PATH;
}
