import { Metadata } from 'next';
import { permanentRedirect, notFound } from 'next/navigation';
import Link from 'next/link';
import { fetchNovelById, fetchChapterByNum } from '@/utils/ssrApi';
import ChapterReaderClient from '@/components/ChapterReaderClient';

export const revalidate = 604800; // 7 days ISR
export const dynamicParams = true;

export function generateStaticParams() {
  return []; // On-demand ISR: built on first request, cached for 7 days
}

interface PageProps {
  params: Promise<{ id: string; chapterNum: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id, chapterNum } = await params;
  const num = parseInt(chapterNum, 10) || 1;

  const [novel, chapter] = await Promise.all([
    fetchNovelById(id, 604800),
    fetchChapterByNum(id, num)
  ]);

  if (!novel || !chapter) {
    return {
      title: 'Chapter Not Found',
      description: 'The requested novel chapter could not be found.',
      robots: { index: false, follow: false },
    };
  }

  const rawTitle = (chapter.title || '').trim();
  const isGenericChapTitle = !rawTitle || rawTitle.toLowerCase() === `chapter ${num}` || rawTitle.toLowerCase() === `chapter${num}`;
  const chapterLabel = isGenericChapTitle ? `Chapter ${num}` : `Chapter ${num}: ${rawTitle}`;

  let excerpt = '';
  if (!chapter.is_locked && chapter.content) {
    const rawStr = Array.isArray(chapter.content) ? chapter.content.join(' ') : String(chapter.content);
    excerpt = rawStr.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 110);
  }

  const isHidden = novel.is_hidden || novel.status === 'hidden';
  const baseTitle = `${novel.title} - ${chapterLabel} Read Online`;
  const descStr = excerpt
    ? `Read ${novel.title} Chapter ${num}: "${excerpt}..." Free English translation on SegyeNovels.`
    : `Read ${novel.title} Chapter ${num} online. Follow ${novel.title} (${novel.author || 'Korean Author'}) in English translation on SegyeNovels.`;
  const canonicalSlug = novel.slug || id;

  return {
    title: baseTitle,
    description: descStr,
    alternates: {
      canonical: `https://www.segyenovels.space/novel/${canonicalSlug}/chapter/${num}`,
    },
    openGraph: {
      title: `${baseTitle} | SegyeNovels`,
      description: descStr,
      url: `https://www.segyenovels.space/novel/${canonicalSlug}/chapter/${num}`,
      type: 'article',
      images: [
        {
          url: novel.cover_image || '/images/logo-wordmark.png',
          width: 800,
          height: 1200,
          alt: `${novel.title} Chapter ${num}`,
        },
      ],
      siteName: 'SegyeNovels',
    },
    twitter: {
      card: 'summary_large_image',
      title: `${baseTitle} | SegyeNovels`,
      description: descStr,
      images: [novel.cover_image || '/images/logo-wordmark.png'],
    },
    robots: isHidden ? { index: false, follow: false } : { index: true, follow: true },
  };
}

export default async function ChapterReadingPage({ params }: PageProps) {
  const { id, chapterNum } = await params;
  const num = parseInt(chapterNum, 10) || 1;

  // Anonymous shared fetch (user-specific unlock/VIP access resolves client-side)
  const [novel, chapter] = await Promise.all([
    fetchNovelById(id, 604800),
    fetchChapterByNum(id, num)
  ]);

  if (!novel || !chapter) {
    notFound();
  }

  // 301 Permanent Redirect: If visitor or Googlebot hits raw MongoDB ID, redirect to clean keyword slug!
  if (novel.slug && id !== novel.slug) {
    permanentRedirect(`/novel/${novel.slug}/chapter/${num}`);
  }

  const canonicalSlug = novel.slug || id;
  const isLocked = Boolean(chapter.is_locked);
  const rawContent = isLocked ? undefined : chapter.content;

  // Compute word count and estimated reading time (using backend metadata for locked chapters too)
  let wordCount = typeof chapter.wordCount === 'number' && chapter.wordCount > 0 ? chapter.wordCount : 0;
  if (wordCount === 0) {
    if (Array.isArray(rawContent)) {
      wordCount = rawContent.join(' ').replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
    } else if (typeof rawContent === 'string') {
      wordCount = rawContent.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
    }
  }
  const readTime = typeof chapter.readTime === 'number' && chapter.readTime > 0
    ? chapter.readTime
    : Math.max(1, Math.ceil(wordCount / 200));

  const slimNovel = {
    _id: novel._id,
    slug: novel.slug,
    title: novel.title,
    total_chapters: novel.total_chapters
  };
  const safeChapter = {
    _id: chapter._id,
    chapterId: chapter.chapterId,
    chapter_number: chapter.chapter_number,
    title: chapter.title,
    content: isLocked ? undefined : rawContent,
    price: chapter.price,
    is_locked: chapter.is_locked,
    wordCount,
    readTime
  };

  const totalChapters = novel.total_chapters || 0;
  const prevChapter = num > 1 ? num - 1 : null;
  const nextChapter = (totalChapters === 0 || num < totalChapters) ? num + 1 : null;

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
        "name": novel.title,
        "item": `https://www.segyenovels.space/novel/${canonicalSlug}`
      },
      {
        "@type": "ListItem",
        "position": 3,
        "name": `Chapter ${num}`,
        "item": `https://www.segyenovels.space/novel/${canonicalSlug}/chapter/${num}`
      }
    ]
  };

  const articleJsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    "headline": `${novel.title} - Chapter ${num}: ${chapter.title}`,
    "articleSection": novel.genres?.[0] || "Web Novel",
    "author": {
      "@type": "Person",
      "name": novel.author || "Korean Author"
    },
    "publisher": {
      "@type": "Organization",
      "name": "SegyeNovels",
      "url": "https://www.segyenovels.space"
    },
    "isPartOf": {
      "@type": "Book",
      "name": novel.title,
      "url": `https://www.segyenovels.space/novel/${canonicalSlug}`
    },
    "wordCount": wordCount,
    "timeRequired": `PT${readTime}M`
  };

  return (
    <div style={{ 
      minHeight: '100vh', 
      background: 'var(--bg-primary)', 
      color: 'var(--text-primary)', 
      fontFamily: 'Merriweather, Georgia, serif', 
      paddingBottom: '120px', 
      transition: 'background-color 0.3s, color 0.3s' 
    }}>
      {/* Schema.org Article & Breadcrumbs */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd) }}
      />

      {/* Interactive Reader Shell + Chapter Content (SSR HTML intact with slim metadata props) */}
      <ChapterReaderClient
        novel={slimNovel}
        chapter={safeChapter}
        chapterNum={num}
        novelId={canonicalSlug}
        isLocked={isLocked}
        initialWordCount={wordCount}
        initialReadTime={readTime}
      />
    </div>
  );
}
