import withSerwistInit from '@serwist/next';
import { buildSecurityHeaders } from './src/lib/security-headers.mjs';

const withSerwist = withSerwistInit({
  swSrc: 'src/app/sw.ts',
  swDest: 'public/sw.js',
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: [
    '@talora/domain',
    '@talora/database',
    '@talora/contracts',
    '@talora/auth',
    '@talora/observability',
  ],
  eslint: {
    ignoreDuringBuilds: true,
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: buildSecurityHeaders(process.env.NODE_ENV === 'production'),
      },
    ];
  },
};

export default withSerwist(nextConfig);
