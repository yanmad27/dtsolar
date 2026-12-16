import { NextResponse, type NextRequest } from 'next/server';
import { legacyRedirect, pickHost } from './lib/legacy-redirect';

// Legacy host -> canonical origin (pages only). Env is read per request (runtime), not inlined at build.
export function middleware(request: NextRequest) {
  const env = process.env;
  const r = legacyRedirect(
    pickHost(request.headers.get('x-forwarded-host'), request.headers.get('host')),
    env['REDIRECT_FROM_HOSTS'],
    env['CANONICAL_ORIGIN'],
    request.nextUrl.pathname,
    request.nextUrl.search,
    request.method,
  );
  return r ? NextResponse.redirect(r.location, r.status) : NextResponse.next();
}

// /api and /socket.io are excluded on purpose: they are proxied by the rewrites and need no canonical-origin redirect.
// This exclusion does not lift the proxy body cap: Next clones the body for every rewrite, and that cap is set by
// `experimental.middlewareClientMaxBodySize` in next.config.mjs (#210).
export const config = { matcher: ['/((?!api(?:/|$)|socket\\.io(?:/|$)|_next/static|_next/image|favicon\\.ico$).*)'] };
