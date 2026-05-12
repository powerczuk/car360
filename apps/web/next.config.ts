import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  // We don't proxy /api through Next — the browser talks directly to the API
  // via NEXT_PUBLIC_API_URL. CORS is enabled on the API side.
};

export default nextConfig;
