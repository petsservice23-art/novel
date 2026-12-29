import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Store ISR & fetch caches on container disk rather than RAM to prevent Railway memory bloat
  cacheMaxMemorySize: 0,
  async redirects() {
    return [
      {
        source: '/sitemap.xml',
        destination: '/sitemap/0.xml',
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
