const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:3001';

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@dt/shared'],
  // engine.io-client always requests `/socket.io/` (with slash) and the API only answers that form; Next's default 308 to
  // `/socket.io` breaks polling/upgrade. Global switch (no per-path option in Next 15): `/x/` stops redirecting to `/x`.
  skipTrailingSlashRedirect: true,
  eslint: { ignoreDuringBuilds: true },
  // Next clones the request body for rewrites and caps the clone at 10 MB by default, so a larger upload through the /api
  // proxy fails with a 500 before it reaches the API. '60mb' parses to 60 MiB and must stay >= FILE_MAX_BYTES (50 MiB, @dt/shared) plus
  // multipart overhead; the headroom also lets an over-limit upload (e.g. 55 MiB) reach the API and get its normal 413.
  experimental: { middlewareClientMaxBodySize: '60mb' },
  // Weekly progress reports are public but unlisted.
  async headers() {
    const noindex = [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }];
    return [
      { source: '/reports/:week', headers: noindex },
      { source: '/weekly-reports/:path*', headers: noindex },
    ];
  },
  // Same-origin proxy so the httpOnly refresh cookie (Path=/api/v1/auth) works in dev.
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${apiOrigin}/api/:path*` },
      // socket.io (polling + websocket upgrade); nginx routes /socket.io in production.
      { source: '/socket.io', destination: `${apiOrigin}/socket.io/` },
      { source: '/socket.io/:path+', destination: `${apiOrigin}/socket.io/:path+` },
    ];
  },
};
export default nextConfig;
