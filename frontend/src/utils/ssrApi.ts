import { cache } from 'react';

// Central SSR & Client API configuration
const PUBLIC_RAILWAY_API = 'https://novel-production-a7e3b704.up.railway.app/api';

const getApiBaseUrl = () => {
  if (process.env.INTERNAL_API_URL) return process.env.INTERNAL_API_URL;
  if (typeof window !== 'undefined' && process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL;
  }
  // When running on server in production or when local backend is not present, use Railway live backend
  if (process.env.NODE_ENV === 'production' || !process.env.NEXT_PUBLIC_API_URL || process.env.NEXT_PUBLIC_API_URL.includes('localhost')) {
    return PUBLIC_RAILWAY_API;
  }
  return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
};

export const API_BASE_URL = getApiBaseUrl();

async function fetchWithFallback(path: string, revalidateSeconds: number): Promise<Response | null> {
  const candidates = [API_BASE_URL];
  if (API_BASE_URL !== PUBLIC_RAILWAY_API && process.env.NODE_ENV === 'production') {
    candidates.push(PUBLIC_RAILWAY_API);
  }

  for (const base of candidates) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(`${base}${path}`, {
          next: { revalidate: revalidateSeconds },
        });
        if (res.ok || res.status === 403 || res.status === 404) {
          return res;
        }
      } catch {
        // Retry or fall back to public Railway endpoint during concurrent backend rebuilds
      }
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
  }
  return null;
}

export interface NovelItem {
  _id: string;
  slug?: string;
  title: string;
  author: string;
  description?: string;
  cover_image: string;
  status: string;
  is_hidden?: boolean;
  publishing_status?: string;
  genres: string[];
  total_chapters?: number;
  rating?: number;
  ratings_count?: number;
  views?: number;
  reads?: number;
  alternative_titles?: string;
  published_year?: string;
  updatedAt?: string;
  createdAt?: string;
}

export interface ChapterItem {
  _id?: string;
  chapter_number: number;
  title: string;
  content?: string | string[];
  is_locked?: boolean;
  price?: number;
  tier?: string;
  chapterId?: string;
  wordCount?: number;
  readTime?: number;
  createdAt?: string;
}

export const fetchAllNovels = cache(async (revalidateSeconds: number = 3600): Promise<NovelItem[]> => {
  try {
    const res = await fetchWithFallback('/novels?slim=1', revalidateSeconds);
    if (!res || !res.ok) return [];
    const data = await res.json();
    const list: NovelItem[] = Array.isArray(data) ? data : (data.novels || []);
    // Filter out hidden novels to respect content rights
    return list.filter(n => !n.is_hidden && n.status !== 'hidden');
  } catch (err) {
    console.error('SSR fetchAllNovels error:', err);
    return [];
  }
});

export const fetchRelatedNovels = cache(async (
  genres: string[] | undefined,
  excludeId: string,
  revalidateSeconds: number = 3600
): Promise<NovelItem[]> => {
  try {
    const cleanGenres = (genres || []).map((g) => g.trim()).filter(Boolean).slice(0, 4);
    const params = new URLSearchParams({ slim: '1', limit: '6' });
    if (cleanGenres.length > 0) params.set('genres', cleanGenres.join(','));
    if (excludeId) params.set('exclude', excludeId);

    const res = await fetchWithFallback(`/novels?${params.toString()}`, revalidateSeconds);
    if (!res || !res.ok) return [];
    const data = await res.json();
    const list: NovelItem[] = Array.isArray(data) ? data : (data.novels || []);
    return list
      .filter((n) => !n.is_hidden && n.status !== 'hidden' && n._id !== excludeId)
      .filter((n) => cleanGenres.length === 0 || n.genres?.some((g) => cleanGenres.includes(g)))
      .slice(0, 6);
  } catch (err) {
    console.error('SSR fetchRelatedNovels error:', err);
    return [];
  }
});

export const fetchNovelById = cache(async (id: string, revalidateSeconds: number = 3600): Promise<NovelItem | null> => {
  try {
    const res = await fetchWithFallback(`/novels/${id}`, revalidateSeconds);
    if (!res || !res.ok) return null;
    const data = await res.json();
    if (!data || data.message || !data.title) return null;
    return data;
  } catch (err) {
    console.error(`SSR fetchNovelById(${id}) error:`, err);
    return null;
  }
});

export const fetchNovelChapters = cache(async (novelId: string, revalidateSeconds: number = 3600): Promise<ChapterItem[]> => {
  try {
    const res = await fetchWithFallback(`/chapters/novel/${novelId}`, revalidateSeconds);
    if (!res || !res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data.sort((a, b) => a.chapter_number - b.chapter_number);
  } catch (err) {
    console.error(`SSR fetchNovelChapters(${novelId}) error:`, err);
    return [];
  }
});

/**
 * Anonymous, public SSR chapter fetch wrapped in React cache() to dedupe
 * generateMetadata and Page calls, and cached on ISR for 7 days (604800s).
 * Never sends cookies or user auth tokens; never returns locked chapter text.
 */
export const fetchChapterByNum = cache(async (
  novelId: string,
  chapterNum: string | number
): Promise<ChapterItem | null> => {
  try {
    const res = await fetchWithFallback(`/chapters/novel/${novelId}/chapter/${chapterNum}`, 604800);
    if (!res) return null;

    if (res.status === 403) {
      const data = await res.json().catch(() => ({}));
      return {
        chapter_number: Number(chapterNum),
        title: data.title || `Chapter ${chapterNum}`,
        is_locked: true,
        price: data.price || 10,
        tier: data.tier || 'coin',
        chapterId: data.chapterId || '',
        wordCount: typeof data.wordCount === 'number' ? data.wordCount : 0,
        readTime: typeof data.readTime === 'number' ? data.readTime : 1,
      };
    }

    if (!res.ok) return null;
    const data: ChapterItem = await res.json();
    if (data?.is_locked) {
      // Defensive guard: never cache/leak locked body in shared SSR output
      const { content: _omitted, ...safeMeta } = data;
      return safeMeta;
    }
    return data;
  } catch (err) {
    console.error(`SSR fetchChapterByNum error:`, err);
    return null;
  }
});
