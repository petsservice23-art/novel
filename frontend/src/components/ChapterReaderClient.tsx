'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import axios from 'axios';
import { toast } from 'react-hot-toast';
import { API_BASE_URL, NovelItem, ChapterItem } from '@/utils/ssrApi';

interface ChapterReaderClientProps {
  novel: Pick<NovelItem, '_id' | 'slug' | 'title' | 'total_chapters'>;
  chapter: ChapterItem;
  chapterNum: number;
  novelId: string;
  isLocked: boolean;
  initialWordCount?: number;
  initialReadTime?: number;
}

const computeWordCount = (rawContent: string | string[] | undefined): number => {
  if (!rawContent) return 0;
  if (Array.isArray(rawContent)) {
    return rawContent.join(' ').replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  }
  if (typeof rawContent === 'string') {
    return rawContent.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  }
  return 0;
};

export default function ChapterReaderClient({
  novel,
  chapter: initialChapter,
  chapterNum,
  novelId,
  isLocked: initialIsLocked,
  initialWordCount = 0,
  initialReadTime = 1
}: ChapterReaderClientProps) {
  const router = useRouter();
  const { user, loading: authLoading, fetchUser } = useAuth();

  const [chapter, setChapter] = useState<ChapterItem>(initialChapter);
  const [isLocked, setIsLocked] = useState(initialIsLocked);
  const [checkingAccess, setCheckingAccess] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [fontSize, setFontSize] = useState(18);
  const [showSettings, setShowSettings] = useState(false);

  // Guard so read tracking fires once per unlocked chapter view
  const trackedKeyRef = useRef<string>('');

  // Audio Reader (TTS) State
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceGender, setVoiceGender] = useState<'default' | 'female' | 'male'>('default');
  const [selectedVoice, setSelectedVoice] = useState<number>(-1);
  const [speechRate, setSpeechRate] = useState(1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [ttsProgress, setTtsProgress] = useState<{ current: number; total: number }>({ current: 0, total: 0 });
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const chunksRef = useRef<string[]>([]);
  const chunkIndexRef = useRef<number>(0);
  const isReadingActiveRef = useRef<boolean>(false);
  const voiceGenderRef = useRef<'default' | 'female' | 'male'>('default');
  const selectedVoiceRef = useRef<number>(-1);
  const speechRateRef = useRef<number>(1);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);

  useEffect(() => { voiceGenderRef.current = voiceGender; }, [voiceGender]);
  useEffect(() => { selectedVoiceRef.current = selectedVoice; }, [selectedVoice]);
  useEffect(() => { speechRateRef.current = speechRate; }, [speechRate]);
  useEffect(() => { voicesRef.current = voices; }, [voices]);

  // Sync if navigating across chapters cleanly
  useEffect(() => {
    setChapter(initialChapter);
    setIsLocked(initialIsLocked);
    isReadingActiveRef.current = false;
    chunksRef.current = [];
    chunkIndexRef.current = 0;
    setIsPlaying(false);
    setIsPaused(false);
    setTtsProgress({ current: 0, total: 0 });
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, [initialChapter, initialIsLocked]);

  // If SSR rendered locked (because Railway's jwt cookie isn't sent to Vercel SSR),
  // verify directly from browser with credentials to load already-unlocked / VIP / Admin content!
  useEffect(() => {
    if (!initialIsLocked || authLoading || !user) return;
    let cancelled = false;

    const verifyAccessAndLoad = async () => {
      setCheckingAccess(true);
      try {
        const res = await axios.get(
          `${API_BASE_URL}/chapters/novel/${novel._id || novelId}/chapter/${chapterNum}`,
          { withCredentials: true }
        );
        if (!cancelled && res.data && res.data.content) {
          setChapter(res.data);
          setIsLocked(false);
        }
      } catch (err: any) {
        // 403 expected if chapter still needs unlocking — update wordCount metadata if returned
        const meta = err.response?.data;
        if (!cancelled && meta && typeof meta.wordCount === 'number' && meta.wordCount > 0) {
          setChapter(prev => ({
            ...prev,
            wordCount: meta.wordCount,
            readTime: meta.readTime || prev.readTime,
            chapterId: meta.chapterId || prev.chapterId,
            price: meta.price || prev.price
          }));
        }
      } finally {
        if (!cancelled) setCheckingAccess(false);
      }
    };

    verifyAccessAndLoad();
    return () => { cancelled = true; };
  }, [initialIsLocked, authLoading, user?._id, novel._id, novelId, chapterNum]);

  // Track reading history & calendar-day reading streak once chapter is unlocked & readable
  useEffect(() => {
    if (isLocked || authLoading || !user?._id || !novel._id) return;
    const key = `${novel._id}:${chapterNum}`;
    if (trackedKeyRef.current === key) return;
    trackedKeyRef.current = key;

    axios
      .post(
        `${API_BASE_URL}/retention/track-read`,
        { novelId: novel._id, chapterNumber: chapterNum },
        { withCredentials: true }
      )
      .then(() => fetchUser())
      .catch(() => {});
  }, [isLocked, authLoading, user?._id, novel._id, chapterNum]);

  // Load Voices for TTS
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    const loadVoices = () => {
      const availableVoices = window.speechSynthesis.getVoices();
      if (availableVoices.length > 0) {
        setVoices(availableVoices);
        voicesRef.current = availableVoices;
      }
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;

    return () => {
      isReadingActiveRef.current = false;
      window.speechSynthesis.cancel();
    };
  }, []);

  const stripHtml = (html: string) => {
    if (typeof document === 'undefined') return html;
    const tmp = document.createElement('DIV');
    tmp.innerHTML = html;
    return tmp.textContent || tmp.innerText || '';
  };

  const splitTextIntoSpeechChunks = (raw: string): string[] => {
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (!clean) return [];

    // Split on sentence boundaries first so speech pauses naturally and avoids Chrome's 15s cutoff
    const sentences = clean.match(/[^.!?]+(?:[.!?]+|$)/g) || [clean];
    const chunks: string[] = [];
    let current = '';

    for (const s of sentences) {
      const sentence = s.trim();
      if (!sentence) continue;

      if (sentence.length > 220) {
        if (current) {
          chunks.push(current.trim());
          current = '';
        }
        const words = sentence.split(/\s+/);
        let sub = '';
        for (const w of words) {
          if ((sub + ' ' + w).trim().length > 200) {
            if (sub) chunks.push(sub.trim());
            sub = w;
          } else {
            sub = (sub ? sub + ' ' : '') + w;
          }
        }
        if (sub) chunks.push(sub.trim());
      } else if ((current + ' ' + sentence).trim().length > 220) {
        if (current) chunks.push(current.trim());
        current = sentence;
      } else {
        current = (current ? current + ' ' : '') + sentence;
      }
    }
    if (current.trim()) chunks.push(current.trim());
    return chunks;
  };

  const resolveVoiceAndPitch = (
    gender: 'default' | 'female' | 'male',
    manualIndex: number,
    availableVoices: SpeechSynthesisVoice[]
  ): { voice: SpeechSynthesisVoice | null; pitch: number } => {
    if (manualIndex >= 0 && availableVoices[manualIndex]) {
      return { voice: availableVoices[manualIndex], pitch: 1.0 };
    }

    const englishVoices = availableVoices.filter((v) => /^en([-_]|$)/i.test(v.lang));
    const pool = englishVoices.length > 0 ? englishVoices : availableVoices;

    if (gender === 'female') {
      const femaleRegex = /female|woman|zira|aria|jenny|hazel|susan|libby|sonia|emma|ava|michelle|samantha|victoria|karen|moira|tessa|serena|fiona|kate|natasha|google us english|google uk english female/i;
      const match = pool.find((v) => femaleRegex.test(v.name));
      return {
        voice: match || pool.find((v) => v.default) || pool[0] || null,
        pitch: match ? 1.04 : 1.18
      };
    }

    if (gender === 'male') {
      const maleRegex = /(\bmale\b|\bman\b|david|mark|george|daniel|ryan|guy|andrew|christopher|eric|roger|steffan|tony|liam|alex|fred|arthur|oliver|james|thomas|richard|google uk english male)/i;
      const match = pool.find((v) => maleRegex.test(v.name) && !/female|woman/i.test(v.name));
      return {
        voice: match || pool.find((v) => v.default) || pool[0] || null,
        pitch: match ? 0.98 : 0.82
      };
    }

    return {
      voice: pool.find((v) => v.default) || pool[0] || null,
      pitch: 1.0
    };
  };

  const speakChunkAt = (index: number) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const chunks = chunksRef.current;
    if (!isReadingActiveRef.current || index >= chunks.length) {
      isReadingActiveRef.current = false;
      setIsPlaying(false);
      setIsPaused(false);
      setTtsProgress({ current: 0, total: chunks.length });
      return;
    }

    chunkIndexRef.current = index;
    setTtsProgress({ current: index + 1, total: chunks.length });

    const utterance = new SpeechSynthesisUtterance(chunks[index]);
    const { voice, pitch } = resolveVoiceAndPitch(
      voiceGenderRef.current,
      selectedVoiceRef.current,
      voicesRef.current
    );
    if (voice) utterance.voice = voice;
    utterance.rate = speechRateRef.current;
    utterance.pitch = pitch;

    utterance.onend = () => {
      if (!isReadingActiveRef.current) return;
      if (index + 1 < chunksRef.current.length) {
        speakChunkAt(index + 1);
      } else {
        isReadingActiveRef.current = false;
        chunkIndexRef.current = 0;
        setIsPlaying(false);
        setIsPaused(false);
        setTtsProgress({ current: 0, total: 0 });
      }
    };

    utterance.onerror = (ev) => {
      if (ev.error === 'interrupted' || ev.error === 'canceled') return;
      isReadingActiveRef.current = false;
      setIsPlaying(false);
      setIsPaused(false);
    };

    utteranceRef.current = utterance;
    window.speechSynthesis.speak(utterance);
  };

  const restartCurrentChunkIfPlaying = () => {
    if (!isPlaying || isPaused || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    isReadingActiveRef.current = false;
    window.speechSynthesis.cancel();
    setTimeout(() => {
      isReadingActiveRef.current = true;
      speakChunkAt(chunkIndexRef.current);
    }, 60);
  };

  const handlePlayPause = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      toast.error('Text-to-speech is not supported on this browser.');
      return;
    }

    if (isPlaying && !isPaused) {
      // Pause reliably by stopping current utterance and remembering chunk index
      isReadingActiveRef.current = false;
      window.speechSynthesis.cancel();
      setIsPaused(true);
      return;
    }

    if (isPlaying && isPaused) {
      isReadingActiveRef.current = true;
      setIsPaused(false);
      speakChunkAt(chunkIndexRef.current);
      return;
    }

    const domArticleText = typeof document !== 'undefined'
      ? (document.querySelector('article.chapter-content-body')?.textContent || '')
      : '';
    const textToRead = Array.isArray(chapter.content)
      ? chapter.content.join('. ')
      : (stripHtml(typeof chapter.content === 'string' ? chapter.content : '') || domArticleText);

    const chunks = splitTextIntoSpeechChunks(textToRead);
    if (chunks.length === 0) {
      toast.error('No chapter text available to read.');
      return;
    }

    window.speechSynthesis.cancel();
    chunksRef.current = chunks;
    chunkIndexRef.current = 0;
    isReadingActiveRef.current = true;
    setIsPlaying(true);
    setIsPaused(false);
    setTimeout(() => speakChunkAt(0), 40);
  };

  const handleStop = () => {
    isReadingActiveRef.current = false;
    chunkIndexRef.current = 0;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsPlaying(false);
    setIsPaused(false);
    setTtsProgress({ current: 0, total: 0 });
  };

  const handleUnlock = async () => {
    if (!user) {
      toast.error('Please sign in to unlock this chapter');
      router.push('/login');
      return;
    }

    const price = chapter.price || 10;
    const bypassLock = user.role === 'admin' || user.is_vip;
    if (!bypassLock && (user.coins || 0) < price) {
      toast.error(`Insufficient coins. You have ${user.coins || 0} ©, need ${price} ©.`);
      router.push('/coins');
      return;
    }

    setUnlocking(true);
    try {
      let targetId = chapter.chapterId || chapter._id;
      if (!targetId) {
        const listRes = await axios.get(`${API_BASE_URL}/chapters/novel/${novel._id || novelId}`, { withCredentials: true });
        const match = (listRes.data || []).find((c: any) => c.chapter_number === chapterNum);
        targetId = match?._id;
      }

      if (!targetId) {
        toast.error('Could not locate chapter ID to unlock');
        return;
      }

      const unlockRes = await axios.post(`${API_BASE_URL}/chapters/${targetId}/unlock`, {}, { withCredentials: true });

      // Load full unlocked content directly from unlock response or fresh authenticated GET
      let unlockedChapter = unlockRes.data?.chapter;
      if (!unlockedChapter || !unlockedChapter.content) {
        const freshRes = await axios.get(
          `${API_BASE_URL}/chapters/novel/${novel._id || novelId}/chapter/${chapterNum}`,
          { withCredentials: true }
        );
        unlockedChapter = freshRes.data;
      }

      if (unlockedChapter && unlockedChapter.content) {
        setChapter(unlockedChapter);
        setIsLocked(false);
        toast.success('Chapter unlocked with © coins!');
        await fetchUser();
      } else {
        toast.error('Unlocked, but chapter content could not be loaded yet. Refreshing...');
        await fetchUser();
        window.location.reload();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Unlock failed');
    } finally {
      setUnlocking(false);
    }
  };

  const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });
  const scrollToBottom = () => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });

  const totalChapters = novel.total_chapters || 0;
  const prevChapter = chapterNum > 1 ? chapterNum - 1 : null;
  const nextChapter = (totalChapters === 0 || chapterNum < totalChapters) ? chapterNum + 1 : null;

  const rawContent = chapter.content;
  const computedFromContent = computeWordCount(rawContent);
  const wordCount =
    computedFromContent > 0
      ? computedFromContent
      : (typeof chapter.wordCount === 'number' && chapter.wordCount > 0 ? chapter.wordCount : initialWordCount);
  const readTime =
    computedFromContent > 0
      ? Math.max(1, Math.ceil(computedFromContent / 200))
      : (typeof chapter.readTime === 'number' && chapter.readTime > 0 ? chapter.readTime : initialReadTime);

  return (
    <>
      {/* Sticky Reader Controls Header */}
      <nav style={{
        position: 'sticky',
        top: 0,
        background: 'var(--bg-card)',
        backdropFilter: 'blur(10px)',
        borderBottom: '1px solid var(--border)',
        padding: '12px 20px',
        zIndex: 100,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        fontFamily: 'Inter, system-ui, sans-serif'
      }}>
        <Link
          href={`/novel/${novelId}`}
          prefetch={false}
          style={{ color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '8px', textDecoration: 'none' }}
          aria-label="Back to Novel Overview"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m15 18-6-6 6-6"/></svg>
          <span style={{ fontSize: '13px', fontWeight: '500' }}>Index</span>
        </Link>

        <span style={{ fontWeight: '600', fontSize: '14px', color: 'var(--text-primary)', letterSpacing: '-0.01em', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '55%', textAlign: 'center' }}>
          {novel.title} &bull; Ch. {chapterNum}
        </span>

        <button
          onClick={() => setShowSettings(!showSettings)}
          style={{ background: 'transparent', color: 'var(--text-secondary)', border: 'none', cursor: 'pointer', display: 'flex', padding: '6px' }}
          aria-label="Reader Settings"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
        </button>

        {showSettings && (
          <div style={{
            position: 'absolute', top: '56px', right: '16px', background: 'var(--bg-card)',
            border: '1px solid var(--border)', borderRadius: '14px', padding: '20px', width: '280px',
            boxShadow: '0 20px 50px rgba(0,0,0,0.3)', display: 'grid', gap: '16px', zIndex: 1000
          }}>
            <div>
              <p style={{ fontSize: '11px', fontWeight: '700', color: 'var(--text-muted)', marginBottom: '8px', letterSpacing: '0.05em' }}>FONT SIZE</p>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  onClick={() => setFontSize(prev => Math.max(14, prev - 2))}
                  style={{ ...settingsBtnStyle, background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border)' }}
                >
                  A-
                </button>
                <div style={{ ...settingsBtnStyle, flex: 2, background: 'transparent', color: 'var(--text-primary)', cursor: 'default', border: '1px solid var(--border)' }}>
                  {fontSize}px
                </div>
                <button
                  onClick={() => setFontSize(prev => Math.min(32, prev + 2))}
                  style={{ ...settingsBtnStyle, background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border)' }}
                >
                  A+
                </button>
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border)', paddingTop: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                <p style={{ fontSize: '11px', fontWeight: '700', color: 'var(--text-muted)', letterSpacing: '0.05em', margin: 0 }}>AUDIO READER (TTS)</p>
                {ttsProgress.total > 0 && (
                  <span style={{ fontSize: '10px', fontWeight: '700', color: 'var(--accent)' }}>
                    {ttsProgress.current}/{ttsProgress.total}
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', gap: '6px', marginBottom: '10px' }}>
                {(['default', 'female', 'male'] as const).map((mode) => {
                  const active = selectedVoice === -1 && voiceGender === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => {
                        setVoiceGender(mode);
                        setSelectedVoice(-1);
                        voiceGenderRef.current = mode;
                        selectedVoiceRef.current = -1;
                        restartCurrentChunkIfPlaying();
                      }}
                      style={{
                        flex: 1,
                        padding: '6px 8px',
                        borderRadius: '8px',
                        fontSize: '11px',
                        fontWeight: '700',
                        textTransform: 'capitalize',
                        cursor: 'pointer',
                        border: active ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                        background: active ? 'var(--accent)' : 'var(--bg-secondary)',
                        color: active ? '#fff' : 'var(--text-primary)'
                      }}
                    >
                      {mode}
                    </button>
                  );
                })}
              </div>

              <select
                value={selectedVoice}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setSelectedVoice(val);
                  selectedVoiceRef.current = val;
                  restartCurrentChunkIfPlaying();
                }}
                style={{ width: '100%', padding: '8px 10px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', borderRadius: '8px', marginBottom: '10px', outline: 'none', fontSize: '12px' }}
              >
                <option value={-1} style={{ background: 'var(--bg-card)', color: 'var(--text-primary)' }}>
                  Auto ({voiceGender.charAt(0).toUpperCase() + voiceGender.slice(1)} Voice)
                </option>
                {voices.map((v, i) => (
                  <option key={i} value={i} style={{ background: 'var(--bg-card)', color: 'var(--text-primary)' }}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Speed</span>
                <input
                  type="range" min="0.5" max="2" step="0.1" value={speechRate}
                  onChange={(e) => {
                    const nextRate = Number(e.target.value);
                    setSpeechRate(nextRate);
                    speechRateRef.current = nextRate;
                    restartCurrentChunkIfPlaying();
                  }}
                  style={{ flex: 1, margin: '0 10px', accentColor: 'var(--accent)' }}
                />
                <span style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: '600' }}>{speechRate}x</span>
              </div>

              <div style={{ display: 'flex', gap: '8px' }}>
                <button onClick={handlePlayPause} style={{ ...settingsBtnStyle, background: 'var(--accent)', color: '#fff', border: 'none', fontWeight: '600' }}>
                  {isPlaying && !isPaused ? 'Pause' : 'Play'}
                </button>
                <button onClick={handleStop} disabled={!isPlaying} style={{ ...settingsBtnStyle, background: 'var(--bg-secondary)', color: 'var(--text-primary)', border: '1px solid var(--border)', opacity: !isPlaying ? 0.5 : 1 }}>
                  Stop
                </button>
              </div>
            </div>
          </div>
        )}
      </nav>

      {/* Main Chapter Content Container */}
      <main style={{ maxWidth: '740px', margin: '36px auto 0', padding: '0 24px' }}>
        {/* Semantic Breadcrumbs */}
        <nav aria-label="Breadcrumb" style={{ marginBottom: '24px', fontSize: '13px', color: 'var(--text-muted)', fontFamily: 'Inter, system-ui, sans-serif' }}>
          <Link href="/" prefetch={false} style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}>Home</Link>
          <span style={{ margin: '0 8px' }}>&gt;</span>
          <Link href={`/novel/${novelId}`} prefetch={false} style={{ color: 'var(--text-secondary)', textDecoration: 'none' }}>{novel.title}</Link>
          <span style={{ margin: '0 8px' }}>&gt;</span>
          <span style={{ color: 'var(--text-primary)', fontWeight: '600' }}>Chapter {chapterNum}</span>
        </nav>

        {/* Chapter Header Block */}
        <header style={{ textAlign: 'center', marginBottom: '36px', fontFamily: 'Inter, system-ui, sans-serif' }}>
          <p style={{ color: 'var(--accent)', fontSize: '14px', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '8px' }}>
            {novel.title}
          </p>
          <h1 style={{ fontSize: 'clamp(24px, 4vw, 32px)', fontWeight: '700', marginBottom: '18px', color: 'var(--text-primary)', lineHeight: 1.35 }}>
            {chapter.title || `Chapter ${chapterNum}`}
          </h1>

          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '12px',
            border: '1px solid var(--border)',
            background: 'var(--bg-secondary)',
            borderRadius: '100px',
            padding: '6px 18px',
            fontSize: '13px',
            color: 'var(--text-secondary)'
          }}>
            <span>{wordCount.toLocaleString()} words</span>
            <span>&bull;</span>
            <span>{readTime} min read</span>
          </div>
        </header>

        {/* Lock Overlay OR Story Body */}
        {isLocked ? (
          <div style={{
            maxWidth: '540px',
            margin: '20px auto 40px',
            textAlign: 'center',
            padding: '40px 24px',
            background: 'var(--bg-card)',
            border: '1px solid var(--border)',
            borderRadius: '16px',
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.2)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '16px',
            fontFamily: 'Inter, system-ui, sans-serif'
          }}>
            <div>
              <div style={{ fontSize: '32px', marginBottom: '8px' }}>🔒</div>
              <h2 style={{ marginBottom: '6px', fontSize: '20px', fontWeight: '700', color: 'var(--text-primary)' }}>
                {checkingAccess ? 'Checking Chapter Access...' : 'Premium Chapter Locked'}
              </h2>
              <p style={{ color: 'var(--text-secondary)', fontSize: '14px', lineHeight: '1.5' }}>
                {checkingAccess
                  ? 'Verifying your unlocked chapters and account privileges...'
                  : `Unlock Chapter ${chapterNum} with © coins to continue reading instantly.`}
              </p>
            </div>

            {!checkingAccess && (
              <button
                onClick={handleUnlock}
                disabled={unlocking}
                style={{
                  background: 'var(--accent-gradient)',
                  color: '#fff',
                  padding: '13px 28px',
                  borderRadius: '100px',
                  border: 'none',
                  fontWeight: '700',
                  fontSize: '15px',
                  cursor: unlocking ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  boxShadow: '0 4px 15px rgba(182, 154, 207, 0.4)'
                }}
              >
                <span style={{ color: '#fbbf24', fontWeight: '800', fontSize: '16px' }}>©</span>
                {unlocking ? 'Unlocking Chapter...' : `Unlock for ${chapter.price || 10} © Coins`}
              </button>
            )}
          </div>
        ) : (
          <>
            <article
              className="chapter-content-body"
              style={{
                fontSize: `${fontSize}px`,
                lineHeight: '2.1',
                color: 'var(--text-primary)',
                textAlign: 'left'
              }}
            >
              {Array.isArray(rawContent) ? (
                rawContent.map((paragraph: string, idx: number) => (
                  <p key={idx} style={{ marginBottom: '1.6em', whiteSpace: 'pre-line' }}>
                    {paragraph}
                  </p>
                ))
              ) : typeof rawContent === 'string' && rawContent.includes('<') ? (
                <div dangerouslySetInnerHTML={{ __html: rawContent }} style={{ display: 'flex', flexDirection: 'column', gap: '1.6em' }} />
              ) : typeof rawContent === 'string' && rawContent.trim().length > 0 ? (
                rawContent.split(/\r?\n\r?\n/).map((paragraph: string, idx: number) => (
                  <p key={idx} style={{ marginBottom: '1.6em', whiteSpace: 'pre-line' }}>
                    {paragraph}
                  </p>
                ))
              ) : (
                <p style={{ color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                  No chapter content loaded.
                </p>
              )}
            </article>

            {/* Semantic Next / Previous Chapter Links */}
            <footer style={{ marginTop: '60px', paddingTop: '32px', borderTop: '1px solid var(--border)', textAlign: 'center', fontFamily: 'Inter, system-ui, sans-serif' }}>
              <p style={{ color: 'var(--text-secondary)', fontSize: '15px', marginBottom: '20px' }}>
                Finished reading Chapter {chapterNum}?
              </p>
              <div style={{ display: 'flex', justifyContent: 'center', gap: '14px', flexWrap: 'wrap' }}>
                {prevChapter && (
                  <Link
                    href={`/novel/${novelId}/chapter/${prevChapter}`}
                    prefetch={false}
                    style={{
                      padding: '12px 24px',
                      borderRadius: '100px',
                      border: '1px solid var(--border)',
                      background: 'var(--bg-card)',
                      color: 'var(--text-primary)',
                      textDecoration: 'none',
                      fontWeight: '600',
                      fontSize: '14px'
                    }}
                  >
                    ← Chapter {prevChapter}
                  </Link>
                )}
                {nextChapter ? (
                  <Link
                    href={`/novel/${novelId}/chapter/${nextChapter}`}
                    prefetch={false}
                    style={{
                      padding: '12px 28px',
                      borderRadius: '100px',
                      border: 'none',
                      background: 'var(--accent-gradient)',
                      color: '#fff',
                      textDecoration: 'none',
                      fontWeight: '700',
                      fontSize: '14px',
                      boxShadow: 'var(--shadow-sm)'
                    }}
                  >
                    Chapter {nextChapter} →
                  </Link>
                ) : (
                  <Link
                    href={`/novel/${novelId}`}
                    prefetch={false}
                    style={{
                      padding: '12px 24px',
                      borderRadius: '100px',
                      border: 'none',
                      background: 'var(--accent-gradient)',
                      color: '#fff',
                      textDecoration: 'none',
                      fontWeight: '700',
                      fontSize: '14px'
                    }}
                  >
                    Back to Novel Index
                  </Link>
                )}
              </div>
            </footer>
          </>
        )}
      </main>

      {/* Floating Bottom Chapter Navigation Bar */}
      <div style={{
        position: 'fixed', bottom: 0, left: 0, right: 0, background: 'var(--bg-card)', borderTop: '1px solid var(--border)',
        padding: '12px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', zIndex: 90,
        fontFamily: 'Inter, system-ui, sans-serif', boxShadow: '0 -4px 20px rgba(0,0,0,0.15)'
      }}>
        {prevChapter ? (
          <Link
            href={`/novel/${novelId}/chapter/${prevChapter}`}
            prefetch={false}
            style={{ color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: '4px', textDecoration: 'none', fontSize: '14px', fontWeight: '600' }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m15 18-6-6 6-6"/></svg>
            <span>Prev</span>
          </Link>
        ) : (
          <span style={{ color: 'var(--text-muted)', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '4px', opacity: 0.4 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m15 18-6-6 6-6"/></svg>
            <span>Prev</span>
          </span>
        )}

        <Link
          href={`/novel/${novelId}`}
          prefetch={false}
          style={{ color: 'var(--text-primary)', fontSize: '13px', fontWeight: '600', textDecoration: 'none' }}
        >
          Ch. {chapterNum} {totalChapters ? `/ ${totalChapters}` : ''}
        </Link>

        {nextChapter ? (
          <Link
            href={`/novel/${novelId}/chapter/${nextChapter}`}
            prefetch={false}
            style={{ color: 'var(--accent)', display: 'flex', alignItems: 'center', gap: '4px', textDecoration: 'none', fontSize: '14px', fontWeight: '600' }}
          >
            <span>Next</span>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 18 6-6-6-6"/></svg>
          </Link>
        ) : (
          <span style={{ color: 'var(--text-muted)', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '4px', opacity: 0.4 }}>
            <span>Next</span>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 18 6-6-6-6"/></svg>
          </span>
        )}
      </div>

      {/* Floating Scroll Controls */}
      <div style={{ position: 'fixed', bottom: '74px', right: '16px', display: 'flex', flexDirection: 'column', gap: '8px', zIndex: 90 }}>
        <button onClick={scrollToTop} style={scrollBtnStyle} aria-label="Scroll to top" title="Scroll to top">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m18 15-6-6-6 6"/></svg>
        </button>
        <button onClick={scrollToBottom} style={scrollBtnStyle} aria-label="Scroll to bottom" title="Scroll to bottom">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m6 9 6 6 6-6"/></svg>
        </button>
      </div>
    </>
  );
}

const settingsBtnStyle: React.CSSProperties = {
  flex: 1,
  padding: '8px',
  borderRadius: '8px',
  border: '1px solid var(--border)',
  background: 'transparent',
  color: 'var(--text-primary)',
  cursor: 'pointer',
  fontSize: '13px'
};

const scrollBtnStyle: React.CSSProperties = {
  width: '36px',
  height: '36px',
  borderRadius: '50%',
  background: 'var(--bg-card)',
  border: '1px solid var(--border)',
  color: 'var(--text-secondary)',
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
};
