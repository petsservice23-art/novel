import { Metadata } from 'next';
import Link from 'next/link';
import { fetchAllNovels } from '@/utils/ssrApi';
import GenreNovelsClient, { GenreNovelCardItem } from '@/components/GenreNovelsClient';

export const revalidate = 3600; // 1 hour ISR
export const dynamicParams = true;

export function generateStaticParams() {
  return []; // On-demand ISR
}

interface PageProps {
  params: Promise<{ genre: string }>;
}

function formatGenreName(slug: string): string {
  if (!slug) return 'Web';
  return decodeURIComponent(slug)
    .split('-')
    .map(word => word.replace(/(^|\()([a-z])/g, (_, prefix, ch) => prefix + ch.toUpperCase()))
    .join(' ');
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { genre } = await params;
  const cleanGenre = formatGenreName(genre);
  const normalizedSlug = decodeURIComponent(genre).toLowerCase().replace(/[\s-]+/g, '');
  const allNovels = await fetchAllNovels();
  const matchingCount = allNovels.filter(n =>
    n.genres?.some(g => g.toLowerCase().replace(/[\s-]+/g, '') === normalizedSlug)
  ).length;

  const baseTitle = `Best ${cleanGenre} Web Novels - Read Online Free`;
  const descStr = `Discover and read ${matchingCount > 0 ? matchingCount + ' ' : ''}translated ${cleanGenre} Korean web novels online for free on SegyeNovels. Follow daily chapter updates, ratings, and reader reviews.`;

  return {
    title: baseTitle,
    description: descStr,
    alternates: {
      canonical: `https://www.segyenovels.space/genres/${encodeURIComponent(genre.toLowerCase())}`,
    },
    robots: matchingCount === 0 ? { index: false, follow: true } : { index: true, follow: true },
    openGraph: {
      title: `${baseTitle} | SegyeNovels`,
      description: descStr,
      url: `https://www.segyenovels.space/genres/${encodeURIComponent(genre.toLowerCase())}`,
      type: 'website',
      siteName: 'SegyeNovels',
      images: [
        {
          url: '/images/logo-wordmark.png',
          width: 1200,
          height: 630,
          alt: `${cleanGenre} Web Novels`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${baseTitle} | SegyeNovels`,
      description: descStr,
      images: ['/images/logo-wordmark.png'],
    },
  };
}

export default async function GenreCategoryPage({ params }: PageProps) {
  const { genre } = await params;
  const cleanGenre = formatGenreName(genre);
  const normalizedSlug = decodeURIComponent(genre).toLowerCase().replace(/[\s-]+/g, '');

  const allNovels = await fetchAllNovels();

  // Match novels by normalized genre name
  const novels = allNovels.filter(n => 
    n.genres?.some(g => g.toLowerCase().replace(/[\s-]+/g, '') === normalizedSlug)
  );

  const initialNovels: GenreNovelCardItem[] = novels.slice(0, 24).map((n) => ({
    _id: n._id,
    slug: n.slug,
    title: n.title,
    author: n.author,
    cover_image: n.cover_image,
    publishing_status: n.publishing_status,
    rating: n.rating
  }));

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "name": "Home",
        "item": "https://www.segyenovels.space"
      },
      {
        "@type": "ListItem",
        "position": 2,
        "name": "Genres",
        "item": "https://www.segyenovels.space/genres"
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": `${cleanGenre} Novels`,
        "item": `https://www.segyenovels.space/genres/${encodeURIComponent(genre.toLowerCase())}`
      }
    ]
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-primary)', color: 'var(--text-primary)', paddingBottom: '80px' }}>
      {/* Schema.org Breadcrumbs */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />

      <div style={{ maxWidth: '1240px', margin: '0 auto', padding: '24px 16px' }}>
        {/* Breadcrumb Navigation */}
        <nav aria-label="Breadcrumb" style={{ marginBottom: '24px', fontSize: '13px', color: 'var(--text-muted)' }}>
          <ol style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', listStyle: 'none', padding: 0, margin: 0, gap: '8px' }}>
            <li>
              <Link href="/" prefetch={false} style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}>Home</Link>
            </li>
            <li aria-hidden="true">&gt;</li>
            <li>
              <Link href="/genres" prefetch={false} style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}>Genres</Link>
            </li>
            <li aria-hidden="true">&gt;</li>
            <li style={{ color: 'var(--text-primary)', fontWeight: '600' }} aria-current="page">
              {cleanGenre}
            </li>
          </ol>
        </nav>

        {/* Category Header */}
        <header style={{ marginBottom: '36px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: '100px', padding: '4px 14px', fontSize: '12px', fontWeight: '700', color: 'var(--accent)', marginBottom: '12px' }}>
            <span>CATEGORY</span>
            <span>•</span>
            <span>{novels.length} {novels.length === 1 ? 'Novel' : 'Novels'} Available</span>
          </div>

          <h1 style={{ fontSize: 'clamp(28px, 4vw, 38px)', fontWeight: '900', letterSpacing: '-0.02em', color: 'var(--text-primary)', marginBottom: '12px' }}>
            {cleanGenre} Web Novels
          </h1>
          <p style={{ fontSize: '15px', color: 'var(--text-secondary)', lineHeight: '1.6', maxWidth: '800px' }}>
            Explore our curated collection of translated <strong>{cleanGenre}</strong> Korean web novels and light novels. Read the latest serialized chapters online with free chapters and daily updates on SegyeNovels.
          </p>
        </header>

        {/* Novels Grid (First 24 SSR for SEO + Client Load More) */}
        <GenreNovelsClient
          initialNovels={initialNovels}
          totalCount={novels.length}
          normalizedSlug={normalizedSlug}
          cleanGenre={cleanGenre}
        />
      </div>
    </div>
  );
}
