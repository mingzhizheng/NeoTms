import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Build does not run ESLint — typecheck (`pnpm typecheck`) is the source of truth.
  eslint: { ignoreDuringBuilds: true },
  // Proxy /api/* to the TMS during dev so the admin and the TMS share an
  // origin (no CORS dance, cookies + Authorization header just work).
  async rewrites() {
    const tms = process.env.TMS_BASE_URL ?? 'http://127.0.0.1:3939';
    return [{ source: '/api/:path*', destination: `${tms}/api/:path*` }];
  },
  // Avoid auto-detecting the parent monorepo's next.config — we don't have one.
  experimental: { typedRoutes: false },
};

export default withNextIntl(nextConfig);
