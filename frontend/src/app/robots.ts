import { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = 'https://www.segyenovels.space';
  const disallowedPaths = [
    '/admin/',
    '/api/',
    '/cdn-cgi/',
    '/login',
    '/register',
    '/profile',
    '/reset-password',
    '/coins/checkout',
  ];

  const aiAndScraperBots = [
    'GPTBot',
    'ChatGPT-User',
    'OAI-SearchBot',
    'ClaudeBot',
    'Claude-Web',
    'anthropic-ai',
    'Bytespider',
    'CCBot',
    'PerplexityBot',
    'Amazonbot',
    'Google-Extended',
    'cohere-ai',
    'Omgilibot',
    'Diffbot',
    'FacebookBot',
    'Meta-ExternalAgent',
    'meta-externalagent',
    'SemrushBot',
    'AhrefsBot',
    'MJ12bot',
    'DotBot',
    'DataForSeoBot',
    'BLEXBot',
  ];

  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/favicon.ico', '/favicon*.png', '/apple-touch-icon.png', '/images/'],
        disallow: disallowedPaths,
      },
      ...aiAndScraperBots.map((bot) => ({
        userAgent: bot,
        disallow: '/',
      })),
    ],
    sitemap: [
      `${baseUrl}/sitemap.xml`,
      `${baseUrl}/sitemap/0.xml`,
      `${baseUrl}/sitemap/1.xml`,
    ],
  };
}
