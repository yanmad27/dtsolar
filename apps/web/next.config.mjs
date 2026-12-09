const apiOrigin = process.env.API_ORIGIN ?? 'http://localhost:3001';

/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@dt/shared'],
  eslint: { ignoreDuringBuilds: true },
  // Same-origin proxy so the httpOnly refresh cookie (Path=/api/v1/auth) works in dev.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }];
  },
};
export default nextConfig;
