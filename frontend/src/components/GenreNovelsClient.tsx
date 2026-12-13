'use client';

import { useState } from 'react';
import Link from 'next/link';
import { API_BASE_URL, NovelItem } from '@/utils/ssrApi';

export type GenreNovelCardItem = Pick<
  NovelItem,
  '_id' | 'slug' | 'title' | 'author' | 'cover_image' | 'publishing_status' | 'rating'
>;

export default function GenreNovelsClient({
  initialNovels,
  totalCount,
  normalizedSlug,
  cleanGenre
}: {
  initialNovels: GenreNovelCardItem[];
  totalCount: number;
  normalizedSlug: string;
  cleanGenre: string;
}) {
  const PAGE_SIZE = 24;
  const [allNovels, setAllNovels] = useState<GenreNovelCardItem[] | null>(null);
  const [visibleCount, setVisibleCount] = useState(initialNovels.length || PAGE_SIZE);
  const [loadingMore, setLoadingMore] = useState(false);

  const novelsSource = allNovels ?? initialNovels;
  const displayedNovels = novelsSource.slice(0, visibleCount);
  const effectiveTotal = allNovels ? allNovels.length : totalCount;
  const hasMore = displayedNovels.length < effectiveTotal;

  const handleLoadMore = async () => {
    if (allNovels) {
      setVisibleCount((prev) => prev + PAGE_SIZE);
      return;
    }

    setLoadingMore(true);
    try {
      const res = await fetch(`${API_BASE_URL}/novels`);
      if (res.ok) {
        const data = await res.json();
        const raw: NovelItem[] = Array.isArray(data) ? data : (data.novels || []);
        const filtered = raw
          .filter((n) => !n.is_hidden && n.status !== 'hidden')
          .filter((n) =>
            n.genres?.some((g) => g.toLowerCase().replace(/[\s-]+/g, '') === normalizedSlug)
          )
          .map((n) => ({
            _id: n._id,
            slug: n.slug,
            title: n.title,
            author: n.author,
            cover_image: n.cover_image,
            publishing_status: n.publishing_status,
            rating: n.rating
          }));
        setAllNovels(filtered);
        setVisibleCount((prev) => prev + PAGE_SIZE);
      }
    } catch {
      // Non-fatal fallback
    } finally {
      setLoadingMore(false);
    }
  };

  if (effectiveTotal === 0) {
    return (
      <div style={{ textAlign: 'center', padding: '80px 20px', background: 'var(--bg-card)', borderRadius: '24px', border: '1px solid var(--border)' }}>
        <h2 style={{ fontSize: '20px', fontWeight: '800', marginBottom: '8px', color: 'var(--text-primary)' }}>
          No novels found in {cleanGenre} yet
        </h2>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '24px' }}>
          Check out other popular genres on SegyeNovels:
        </p>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
          {['Regression', 'Romance', 'Fantasy', 'Action', 'Reincarnation'].map((g) => (
            <Link
              key={g}
              href={`/genres/${g.toLowerCase()}`}
              prefetch={false}
              style={{
                padding: '8px 16px',
                borderRadius: '100px',
                background: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                color: 'var(--text-primary)',
                textDecoration: 'none',
                fontWeight: '600',
                fontSize: '13px'
              }}
            >
              {g} Novels
            </Link>
          ))}
        </div>
      </div>
    );
  }

  return (
    <>
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))',
        gap: '18px',
        rowGap: '26px'
      }}>
        {displayedNovels.map((novel) => {
          const novelSlug = novel.slug || novel._id;
          const isCompleted = (novel.publishing_status || 'completed').toLowerCase() === 'completed';

          return (
            <Link
              key={novel._id}
              href={`/novel/${novelSlug}`}
              prefetch={false}
              style={{ textDecoration: 'none', color: 'inherit' }}
            >
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                cursor: 'pointer',
                transition: 'transform 0.2s'
              }}>
                {/* Cover Container */}
                <div style={{
                  aspectRatio: '2/3',
                  borderRadius: '14px',
                  overflow: 'hidden',
                  position: 'relative',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border)',
                  boxShadow: 'var(--shadow-sm)'
                }}>
                  <img
                    src={novel.cover_image || '/images/logo-wordmark.png'}
                    alt={`${novel.title} Cover`}
                    loading="lazy"
                    decoding="async"
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                  <span style={{
                    position: 'absolute',
                    top: '8px',
                    left: '8px',
                    fontSize: '10px',
                    fontWeight: '700',
                    color: isCompleted ? '#0f766e' : '#047857',
                    background: 'rgba(255, 255, 255, 0.92)',
                    backdropFilter: 'blur(8px)',
                    padding: '2px 8px',
                    borderRadius: '6px'
                  }}>
                    {isCompleted ? 'Completed' : 'Ongoing'}
                  </span>
                </div>

                {/* Novel Details */}
                <div>
                  <h2 style={{
                    fontSize: '14px',
                    fontWeight: '700',
                    color: 'var(--text-primary)',
                    lineHeight: '1.35',
                    marginBottom: '4px',
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden'
                  }}>
                    {novel.title}
                  </h2>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text-muted)' }}>
                    <span>{novel.author || 'Korean Author'}</span>
                    <span>★ {novel.rating ? novel.rating.toFixed(1) : '4.8'}</span>
                  </div>
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {hasMore && (
        <div style={{ display: 'flex', justifyContent: 'center', marginTop: '40px' }}>
          <button
            onClick={handleLoadMore}
            disabled={loadingMore}
            style={{
              padding: '12px 28px',
              borderRadius: '100px',
              border: '1px solid var(--border)',
              background: 'var(--bg-card)',
              color: 'var(--text-primary)',
              fontSize: '14px',
              fontWeight: '700',
              cursor: loadingMore ? 'wait' : 'pointer',
              boxShadow: 'var(--shadow-sm)'
            }}
          >
            {loadingMore
              ? 'Loading more novels...'
              : `Load More Novels (${displayedNovels.length} of ${effectiveTotal})`}
          </button>
        </div>
      )}
    </>
  );
}
