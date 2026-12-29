'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import HeroCarousel from './HeroCarousel';
import TimeAgo from './TimeAgo';
import type { NovelItem } from '@/utils/ssrApi';

const getCleanAuthor = (author?: string) => {
  if (!author) return 'Korean Author';
  const lower = author.toLowerCase();
  if (lower.includes('novelverse') || lower.includes('segyenovels') || lower.includes('admin')) {
    return 'Korean Author';
  }
  return author;
};

const FallbackNovelCard = ({ novel, badge }: { novel: NovelItem; badge?: string }) => {
  const isCompleted = (novel.publishing_status || 'completed').toLowerCase() === 'completed';
  const authorName = getCleanAuthor(novel.author);
  const displayDate =
    novel.updatedAt && novel.createdAt && new Date(novel.updatedAt).getTime() < new Date(novel.createdAt).getTime()
      ? novel.createdAt
      : novel.updatedAt || novel.createdAt;

  return (
    <Link href={`/novel/${novel.slug || novel._id}`} prefetch={false} style={{ textDecoration: 'none', color: 'inherit' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%', cursor: 'pointer' }}>
        <div
          style={{
            aspectRatio: '2/3',
            borderRadius: '12px',
            overflow: 'hidden',
            position: 'relative',
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <img
            src={novel.cover_image}
            alt={`${novel.title} by ${authorName}`}
            loading="lazy"
            decoding="async"
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
          <span
            style={{
              position: 'absolute',
              top: '6px',
              left: '6px',
              fontSize: '9px',
              fontWeight: '700',
              color: isCompleted ? '#0f766e' : '#047857',
              background: 'rgba(255, 255, 255, 0.9)',
              padding: '2px 7px',
              borderRadius: '5px',
              zIndex: 10,
            }}
          >
            {isCompleted ? 'Completed' : 'Ongoing'}
          </span>
          {badge && (
            <span
              style={{
                position: 'absolute',
                top: '6px',
                right: '6px',
                fontSize: '9px',
                fontWeight: '800',
                color: '#fff',
                background: 'linear-gradient(135deg, #f59e0b, #d97706)',
                padding: '2px 6px',
                borderRadius: '4px',
                zIndex: 10,
              }}
            >
              {badge}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
          <h3
            style={{
              fontSize: '13px',
              fontWeight: '700',
              color: 'var(--text-primary)',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              lineHeight: '1.3',
              minHeight: '34px',
            }}
          >
            {novel.title}
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
            <span style={{ color: 'var(--text-secondary)', fontSize: '11px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {authorName}
            </span>
            <span style={{ color: 'var(--text-muted)', fontSize: '11px', fontWeight: '500' }}>
              {novel.total_chapters || 0} chapters · <TimeAgo date={displayDate} />
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
};

export default function HomeFallbackSections() {
  const [novels, setNovels] = useState<NovelItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const apiBase = (process.env.NEXT_PUBLIC_API_URL && !process.env.NEXT_PUBLIC_API_URL.includes('localhost'))
      ? process.env.NEXT_PUBLIC_API_URL
      : 'https://novel-production-a7e3b704.up.railway.app/api';

    fetch(`${apiBase}/novels`)
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        const list: NovelItem[] = Array.isArray(data) ? data : data?.novels || [];
        setNovels(list.filter((n) => !n.is_hidden && n.status !== 'hidden'));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const sortedByUpdated = [...novels].sort(
    (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
  );
  const newArrivals = sortedByUpdated.slice(0, 14);
  const recentlyUpdated = sortedByUpdated.slice(0, 14);
  const topRanked = [...novels].sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 14);
  const heroNovels = novels.slice(0, 15).map((n) => ({
    _id: n._id,
    slug: n.slug,
    title: n.title,
    cover_image: n.cover_image,
    publishing_status: n.publishing_status,
    genres: n.genres,
    total_chapters: n.total_chapters,
  }));

  if (loading) {
    return (
      <div style={{ maxWidth: '1240px', margin: '0 auto', padding: '40px 16px', textAlign: 'center', color: 'var(--text-muted)' }}>
        Loading novels...
      </div>
    );
  }

  return (
    <>
      <HeroCarousel novels={heroNovels} />
      <div style={{ maxWidth: '1240px', margin: '0 auto', padding: '0 16px' }}>
        <section style={{ marginBottom: '48px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h2 style={{ fontSize: '20px', fontWeight: '800', color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>New Arrivals</h2>
            <Link href="/browse?sort=newest" prefetch={false} style={{ color: 'var(--accent)', textDecoration: 'none', fontSize: '13px', fontWeight: '700' }}>
              View all →
            </Link>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '14px' }}>
            {newArrivals.map((novel, idx) => (
              <FallbackNovelCard key={novel._id} novel={novel} badge={idx < 2 ? 'NEW' : undefined} />
            ))}
          </div>
        </section>

        <section style={{ marginBottom: '48px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h2 style={{ fontSize: '20px', fontWeight: '800', color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>Recently Updated</h2>
            <Link href="/browse?sort=updated" prefetch={false} style={{ color: 'var(--accent)', textDecoration: 'none', fontSize: '13px', fontWeight: '700' }}>
              View all →
            </Link>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '14px' }}>
            {recentlyUpdated.map((novel) => (
              <FallbackNovelCard key={novel._id} novel={novel} />
            ))}
          </div>
        </section>

        <section style={{ marginBottom: '48px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
            <h2 style={{ fontSize: '20px', fontWeight: '800', color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>Top Ranked Novels</h2>
            <Link href="/browse?sort=popular" prefetch={false} style={{ color: 'var(--accent)', textDecoration: 'none', fontSize: '13px', fontWeight: '700' }}>
              View all →
            </Link>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: '14px' }}>
            {topRanked.map((novel, idx) => (
              <FallbackNovelCard key={novel._id} novel={novel} badge={`#${idx + 1}`} />
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
