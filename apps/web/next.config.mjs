const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:3001';

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@dt/shared'],
  // engine.io-client always requests `/socket.io/` (with slash) and the API only answers that form; Next's default 308 to
  // `/socket.io` breaks polling/upgrade. Global switch (no per-path option in Next 15): `/x/` stops redirecting to `/x`.
  skipTrailingSlashRedirect: true,
  eslint: { ignoreDuringBuilds: true },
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
