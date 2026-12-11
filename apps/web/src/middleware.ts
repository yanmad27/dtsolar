import { NextResponse, type NextRequest } from 'next/server';
import { legacyRedirectTarget } from './lib/legacy-redirect';

// Legacy host -> canonical origin, 301. Env is read per request (runtime), not inlined at build.
export function middleware(request: NextRequest) {
  const env = process.env;
  const target = legacyRedirectTarget(
    request.headers.get('x-forwarded-host') ?? request.headers.get('host'),
    env['REDIRECT_FROM_HOSTS'],
    env['CANONICAL_ORIGIN'],
    request.nextUrl.pathname,
    request.nextUrl.search,
  );
  return target ? NextResponse.redirect(target, 301) : NextResponse.next();
}

export const config = { matcher: ['/((?!_next/static|_next/image).*)'] };
