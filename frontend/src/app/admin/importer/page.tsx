'use client';

import { useState, useRef } from 'react';
import axios from 'axios';
import { toast } from 'react-hot-toast';
import Link from 'next/link';

interface ParsedChapter {
  chapter_number: number;
  title: string;
  content: string[];
  wordCount: number;
  tier: 'free' | 'coin';
  is_locked: boolean;
  price: number;
}

interface ParsedBook {
  format: 'epub' | 'pdf';
  title: string;
  author: string;
  published_year: string;
  alternative_titles?: string;
  publishing_status?: string;
  description: string;
  cover_image: string;
  genres?: string;
  total_chapters: number;
  free_chapters: number;
  locked_chapters: number;
  chapters: ParsedChapter[];
}

const syncChapterTitleNumber = (title: string, newNum: number): string => {
  if (!title || typeof title !== 'string') return `Chapter ${newNum}`;
  const trimmed = title.trim();
  const match = trimmed.match(/^(?:Chapter|Ch\.?)\s+\d+(.*)$/i);
  if (match) {
    return `Chapter ${newNum}${match[1] || ''}`;
  }
  return trimmed;
};

const textToParagraphs = (raw: string): string[] => {
  const blocks = raw
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (blocks.length > 0) return blocks;
  return raw
    .split(/\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);
};

const countWordsFromParagraphs = (paragraphs: string[] | string): number => {
  const joined = Array.isArray(paragraphs) ? paragraphs.join(' ') : String(paragraphs || '');
  return joined.replace(/<[^>]+>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
};

const splitParagraphBalanced = (
  paragraphs: string[],
  numParts: number
): string[][] => {
  if (numParts <= 1 || paragraphs.length <= 1) return [paragraphs];

  // Expand paragraphs at sentence boundaries only if paragraph count < requested parts
  let units = paragraphs.filter((p) => p.trim().length > 0);
  while (units.length < numParts) {
    let longestIdx = -1;
    let longestLen = 0;
    for (let i = 0; i < units.length; i++) {
      if (units[i].length > longestLen) {
        longestLen = units[i].length;
        longestIdx = i;
      }
    }
    if (longestIdx === -1 || longestLen < 80) break;
    const targetText = units[longestIdx];
    const sentences = targetText.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g);
    if (sentences && sentences.length > 1) {
      const mid = Math.ceil(sentences.length / 2);
      const firstHalf = sentences.slice(0, mid).join('').trim();
      const secondHalf = sentences.slice(mid).join('').trim();
      if (firstHalf && secondHalf) {
        units = [
          ...units.slice(0, longestIdx),
          firstHalf,
          secondHalf,
          ...units.slice(longestIdx + 1),
        ];
        continue;
      }
    }
    // Word fallback if no sentence punctuation exists
    const words = targetText.split(/\s+/);
    if (words.length < 4) break;
    const half = Math.ceil(words.length / 2);
    units = [
      ...units.slice(0, longestIdx),
      words.slice(0, half).join(' '),
      words.slice(half).join(' '),
      ...units.slice(longestIdx + 1),
    ];
  }

  const actualParts = Math.min(numParts, units.length);
  if (actualParts <= 1) return [units];

  const unitWords = units.map((u) => countWordsFromParagraphs([u]));
  const totalWords = unitWords.reduce((a, b) => a + b, 0) || units.length;

  const chunks: string[][] = [];
  let cursor = 0;
  let wordsConsumed = 0;

  for (let p = 0; p < actualParts; p++) {
    const remainingParts = actualParts - p;
    if (remainingParts === 1) {
      chunks.push(units.slice(cursor));
      break;
    }

    const remainingWords = totalWords - wordsConsumed;
    const idealChunkWords = remainingWords / remainingParts;
    const maxEnd = units.length - (remainingParts - 1);

    let chunkWords = 0;
    let end = cursor;
    while (end < maxEnd) {
      const nextWordCount = unitWords[end] || 1;
      const beforeDiff = Math.abs(idealChunkWords - chunkWords);
      const afterDiff = Math.abs(idealChunkWords - (chunkWords + nextWordCount));
      if (end > cursor && afterDiff > beforeDiff) break;
      chunkWords += nextWordCount;
      end++;
      if (chunkWords >= idealChunkWords) break;
    }

    if (end === cursor) {
      chunkWords += unitWords[cursor] || 1;
      end = cursor + 1;
    }

    chunks.push(units.slice(cursor, end));
    wordsConsumed += chunkWords;
    cursor = end;
  }

  return chunks.filter((c) => c.length > 0);
};

const divideChaptersInRange = (
  chapters: ParsedChapter[],
  rangeStart1Based: number,
  rangeEnd1Based: number,
  mode: 'count' | 'words',
  targetValue: number,
  titleStyle: 'chapter' | 'sidestory'
): ParsedChapter[] => {
  const startIdx = Math.max(0, rangeStart1Based - 1);
  const endIdx = Math.min(chapters.length - 1, rangeEnd1Based - 1);
  if (startIdx > endIdx) return chapters;

  const before = chapters.slice(0, startIdx);
  const targetSlice = chapters.slice(startIdx, endIdx + 1);
  const after = chapters.slice(endIdx + 1);

  const sliceWords = targetSlice.map((ch) => Math.max(1, ch.wordCount || countWordsFromParagraphs(ch.content)));
  const totalSliceWords = sliceWords.reduce((a, b) => a + b, 0);

  let partsPerChapter: number[] = [];

  if (mode === 'count') {
    const desiredTotal = Math.max(1, Math.round(targetValue));
    if (desiredTotal <= targetSlice.length) {
      // Merge whole selected range into fewer chapters if desiredTotal < slice length
      const mergedUnits = targetSlice.flatMap((ch) => ch.content || []);
      const splitChunks = splitParagraphBalanced(mergedUnits, desiredTotal);
      const generated: ParsedChapter[] = splitChunks.map((chunk, idx) => ({
        chapter_number: startIdx + idx + 1,
        title: titleStyle === 'sidestory' ? `Side Story ${idx + 1}` : `Chapter ${startIdx + idx + 1}`,
        content: chunk,
        wordCount: countWordsFromParagraphs(chunk),
        tier: 'free',
        is_locked: false,
        price: 0,
      }));
      return [...before, ...generated, ...after];
    }

    const idealWordsPerPart = Math.max(1, totalSliceWords / desiredTotal);
    partsPerChapter = sliceWords.map((w) => Math.max(1, Math.round(w / idealWordsPerPart)));

    // Fine-tune sum(partsPerChapter) to exact desiredTotal
    let currentSum = partsPerChapter.reduce((a, b) => a + b, 0);
    while (currentSum < desiredTotal) {
      let bestIdx = 0;
      let bestDensity = -1;
      for (let i = 0; i < targetSlice.length; i++) {
        const density = sliceWords[i] / partsPerChapter[i];
        if (density > bestDensity) {
          bestDensity = density;
          bestIdx = i;
        }
      }
      partsPerChapter[bestIdx]++;
      currentSum++;
    }
    while (currentSum > desiredTotal) {
      let bestIdx = -1;
      let lowestDensity = Infinity;
      for (let i = 0; i < targetSlice.length; i++) {
        if (partsPerChapter[i] > 1) {
          const density = sliceWords[i] / partsPerChapter[i];
          if (density < lowestDensity) {
            lowestDensity = density;
            bestIdx = i;
          }
        }
      }
      if (bestIdx === -1) break;
      partsPerChapter[bestIdx]--;
      currentSum--;
    }
  } else {
    const maxWords = Math.max(200, Math.round(targetValue));
    partsPerChapter = sliceWords.map((w) => {
      if (w <= maxWords * 1.2) return 1;
      return Math.max(2, Math.round(w / maxWords));
    });
  }

  const generated: ParsedChapter[] = [];
  let sideStoryCounter = 1;
  targetSlice.forEach((ch, i) => {
    const numParts = partsPerChapter[i] || 1;
    const chunks = numParts > 1 ? splitParagraphBalanced(ch.content || [], numParts) : [ch.content || []];
    chunks.forEach((chunk) => {
      const globalNum = startIdx + generated.length + 1;
      const title =
        titleStyle === 'sidestory'
          ? `Side Story ${sideStoryCounter++}`
          : `Chapter ${globalNum}`;
      generated.push({
        chapter_number: globalNum,
        title,
        content: chunk,
        wordCount: countWordsFromParagraphs(chunk),
        tier: 'free',
        is_locked: false,
        price: 0,
      });
    });
  });

  return [...before, ...generated, ...after];
};

export default function BulkImporter() {
  const [activeTab, setActiveTab] = useState<'smart' | 'manual'>('smart');

  // --- Smart EPUB/PDF State ---
  const [file, setFile] = useState<File | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [parsedBook, setParsedBook] = useState<ParsedBook | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState<{ novelId: string; title: string; count: number } | null>(null);

  // Chapter content modal preview / edit & add chapter in preview
  const [freeChaptersLimit, setFreeChaptersLimit] = useState<number>(50);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [editPreviewTitle, setEditPreviewTitle] = useState('');
  const [editPreviewText, setEditPreviewText] = useState('');

  const [showAddPreviewModal, setShowAddPreviewModal] = useState(false);
  const [addPreviewMode, setAddPreviewMode] = useState<'top' | 'between' | 'last'>('last');
  const [addPreviewPos, setAddPreviewPos] = useState<number>(1);
  const [addPreviewTitle, setAddPreviewTitle] = useState('');
  const [addPreviewText, setAddPreviewText] = useState('');
  const [addPreviewSyncTitles, setAddPreviewSyncTitles] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const appendFileInputRef = useRef<HTMLInputElement>(null);

  // Append EPUB/PDF & Simplified Smart Chapter Splitter State
  const [isAppending, setIsAppending] = useState(false);
  const [appendedRange, setAppendedRange] = useState<{ start: number; end: number; fileName: string } | null>(null);
  const [showDivideModal, setShowDivideModal] = useState(false);
  const [divideScope, setDivideScope] = useState<'all' | 'range'>('all');
  const [divideFromCh, setDivideFromCh] = useState<number>(1);
  const [divideToCh, setDivideToCh] = useState<number>(1);
  const [divideMode, setDivideMode] = useState<'count' | 'words'>('count');
  const [divideTargetCount, setDivideTargetCount] = useState<number>(150);
  const [divideTargetWords, setDivideTargetWords] = useState<number>(1500);
  const [divideTitleStyle, setDivideTitleStyle] = useState<'chapter' | 'sidestory'>('chapter');
  const [preSplitSnapshot, setPreSplitSnapshot] = useState<{
    chapters: ParsedChapter[];
    appendedRange: { start: number; end: number; fileName: string } | null;
  } | null>(null);

  // --- Manual Text State ---
  const [manualTitle, setManualTitle] = useState('');
  const [manualAltTitle, setManualAltTitle] = useState('');
  const [manualAuthor, setManualAuthor] = useState('');
  const [manualYear, setManualYear] = useState('');
  const [manualStatus, setManualStatus] = useState('ongoing');
  const [manualCoverUrl, setManualCoverUrl] = useState('');
  const [manualGenres, setManualGenres] = useState('');
  const [manualDescription, setManualDescription] = useState('');
  const [manualBulkText, setManualBulkText] = useState('');
  const [manualDelimiter, setManualDelimiter] = useState('Chapter\\s+\\d+');
  const [isManualImporting, setIsManualImporting] = useState(false);

  const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

  // 1. Handle File Selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const selected = e.target.files[0];
      const ext = selected.name.toLowerCase();
      if (!ext.endsWith('.epub') && !ext.endsWith('.pdf')) {
        toast.error('Please upload an .epub or .pdf file');
        return;
      }
      setFile(selected);
      setParsedBook(null);
      setUploadSuccess(null);
    }
  };

  // 2. Parse EPUB / PDF via Backend
  const handleParseFile = async () => {
    if (!file) return toast.error('Please select an EPUB or PDF file first');
    setIsParsing(true);
    setUploadSuccess(null);

    const formData = new FormData();
    formData.append('book', file);

    const parseToast = toast.loading(`Parsing ${file.name}... extracting cover, metadata & chapters`, { id: 'parse-book' });

    try {
      const res = await axios.post(`${API_URL}/admin/parse-book`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 300000 // 5 minutes for parsing large book files
      });

      const data: ParsedBook = res.data;
      data.publishing_status = data.publishing_status || 'ongoing';
      data.genres = data.genres || 'Fantasy, Romance, Drama';
      const defaultFree = 50;
      setFreeChaptersLimit(defaultFree);
      setAppendedRange(null);
      setPreSplitSnapshot(null);
      const normalizedChapters = applyResequence(data.chapters || [], defaultFree, false);
      const freeCount = normalizedChapters.filter((c) => c.tier === 'free').length;
      setParsedBook({
        ...data,
        chapters: normalizedChapters,
        total_chapters: normalizedChapters.length,
        free_chapters: freeCount,
        locked_chapters: normalizedChapters.length - freeCount,
      });
      toast.success(`Parsed successfully! Found ${normalizedChapters.length} chapters.`, { id: 'parse-book' });
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.message || 'Failed to parse book file', { id: 'parse-book' });
    } finally {
      setIsParsing(false);
    }
  };

  const applyResequence = (
    chaptersList: ParsedChapter[],
    freeLimit: number,
    syncTitles = true
  ): ParsedChapter[] => {
    return chaptersList.map((ch, i) => {
      const newNum = i + 1;
      const isFree = newNum <= freeLimit;
      const nextTitle = syncTitles ? syncChapterTitleNumber(ch.title, newNum) : ch.title;
      return {
        ...ch,
        chapter_number: newNum,
        title: nextTitle,
        tier: isFree ? 'free' : 'coin',
        is_locked: !isFree,
        price: isFree ? 0 : 10,
      };
    });
  };

  const handleFreeLimitChange = (rawValue: string) => {
    if (!parsedBook) return;
    const parsedNum = parseInt(rawValue, 10);
    const nextLimit = isNaN(parsedNum) ? 0 : Math.max(0, parsedNum);
    setFreeChaptersLimit(nextLimit);
    const updated = applyResequence(parsedBook.chapters, nextLimit, false);
    const freeCount = updated.filter((c) => c.tier === 'free').length;
    setParsedBook({
      ...parsedBook,
      chapters: updated,
      total_chapters: updated.length,
      free_chapters: freeCount,
      locked_chapters: updated.length - freeCount,
    });
  };

  // Delete an individual parsed chapter from preview and resequence remaining chapters
  const handleDeleteParsedChapter = (idx: number) => {
    if (!parsedBook) return;
    const removedChapter = parsedBook.chapters[idx];
    const remaining = parsedBook.chapters.filter((_, i) => i !== idx);
    const resequenced = applyResequence(remaining, freeChaptersLimit, true);

    const freeCount = resequenced.filter((c) => c.tier === 'free').length;
    setParsedBook({
      ...parsedBook,
      chapters: resequenced,
      total_chapters: resequenced.length,
      free_chapters: freeCount,
      locked_chapters: resequenced.length - freeCount,
    });

    if (previewIndex !== null) {
      if (previewIndex === idx) setPreviewIndex(null);
      else if (previewIndex > idx) setPreviewIndex(previewIndex - 1);
    }
    toast.success(`Removed "${removedChapter?.title || `Chapter ${idx + 1}`}" and resequenced ${resequenced.length} chapters`);
  };

  const openInspectEditor = (idx: number) => {
    if (!parsedBook || !parsedBook.chapters[idx]) return;
    const ch = parsedBook.chapters[idx];
    setPreviewIndex(idx);
    setEditPreviewTitle(ch.title || `Chapter ${ch.chapter_number}`);
    setEditPreviewText(Array.isArray(ch.content) ? ch.content.join('\n\n') : String(ch.content || ''));
  };

  const handleSaveInspectEdit = () => {
    if (!parsedBook || previewIndex === null) return;
    const paragraphs = textToParagraphs(editPreviewText);
    if (paragraphs.length === 0) {
      toast.error('Chapter content cannot be empty');
      return;
    }
    const updated = [...parsedBook.chapters];
    const target = updated[previewIndex];
    updated[previewIndex] = {
      ...target,
      title: editPreviewTitle.trim() || `Chapter ${target.chapter_number}`,
      content: paragraphs,
      wordCount: countWordsFromParagraphs(paragraphs),
    };
    setParsedBook({ ...parsedBook, chapters: updated });
    setPreviewIndex(null);
    toast.success(`Updated Chapter ${target.chapter_number} in preview!`);
  };

  const openAddPreviewChapterModal = () => {
    if (!parsedBook) return;
    const nextPos = parsedBook.chapters.length + 1;
    setAddPreviewMode('last');
    setAddPreviewPos(nextPos);
    setAddPreviewTitle(`Chapter ${nextPos}`);
    setAddPreviewText('');
    setAddPreviewSyncTitles(true);
    setShowAddPreviewModal(true);
  };

  const handleAddPreviewChapter = () => {
    if (!parsedBook) return;
    const paragraphs = textToParagraphs(addPreviewText);
    if (paragraphs.length === 0) {
      toast.error('Please enter chapter text');
      return;
    }

    const total = parsedBook.chapters.length;
    const targetPos = addPreviewMode === 'top'
      ? 1
      : addPreviewMode === 'last'
        ? total + 1
        : Math.max(1, Math.min(addPreviewPos || 1, total + 1));

    const newChapter: ParsedChapter = {
      chapter_number: targetPos,
      title: addPreviewTitle.trim() || `Chapter ${targetPos}`,
      content: paragraphs,
      wordCount: countWordsFromParagraphs(paragraphs),
      tier: targetPos <= freeChaptersLimit ? 'free' : 'coin',
      is_locked: targetPos > freeChaptersLimit,
      price: targetPos <= freeChaptersLimit ? 0 : 10,
    };

    const nextList = [...parsedBook.chapters];
    nextList.splice(targetPos - 1, 0, newChapter);
    const resequenced = applyResequence(nextList, freeChaptersLimit, addPreviewSyncTitles);
    const freeCount = resequenced.filter((c) => c.tier === 'free').length;

    setParsedBook({
      ...parsedBook,
      chapters: resequenced,
      total_chapters: resequenced.length,
      free_chapters: freeCount,
      locked_chapters: resequenced.length - freeCount,
    });
    setShowAddPreviewModal(false);
    toast.success(`Added Chapter ${targetPos} and resequenced ${resequenced.length} chapters!`);
  };

  // 2b. Append Another EPUB / PDF Below Existing Preview Chapters
  const handleAppendFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const appendFile = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!appendFile || !parsedBook) return;

    const ext = appendFile.name.toLowerCase();
    if (!ext.endsWith('.epub') && !ext.endsWith('.pdf')) {
      toast.error('Please select an .epub or .pdf file to append');
      return;
    }

    setIsAppending(true);
    const formData = new FormData();
    formData.append('book', appendFile);
    toast.loading(`Appending "${appendFile.name}"...`, { id: 'append-book' });

    try {
      const res = await axios.post(`${API_URL}/admin/parse-book`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 300000,
      });

      const appendedData: ParsedBook = res.data;
      const incomingChapters = (appendedData.chapters || []).filter(
        (c) => Array.isArray(c.content) && c.content.length > 0
      );

      if (incomingChapters.length === 0) {
        toast.error(`No readable chapters found inside "${appendFile.name}"`, { id: 'append-book' });
        return;
      }

      const startNum = parsedBook.chapters.length + 1;
      const combined = [...parsedBook.chapters, ...incomingChapters];
      const resequenced = applyResequence(combined, freeChaptersLimit, true);
      const freeCount = resequenced.filter((c) => c.tier === 'free').length;
      const endNum = resequenced.length;

      setPreSplitSnapshot(null);
      setAppendedRange({
        start: startNum,
        end: endNum,
        fileName: appendFile.name,
      });
      setParsedBook({
        ...parsedBook,
        chapters: resequenced,
        total_chapters: resequenced.length,
        free_chapters: freeCount,
        locked_chapters: resequenced.length - freeCount,
      });

      toast.success(
        `Appended ${incomingChapters.length} chapters from "${appendFile.name}" (Ch. ${startNum}–${endNum})!`,
        { id: 'append-book' }
      );
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.message || 'Failed to parse appended file', { id: 'append-book' });
    } finally {
      setIsAppending(false);
    }
  };

  // 2c. Open Simplified Divide Chapters Modal
  const openDivideModal = () => {
    if (!parsedBook || parsedBook.chapters.length === 0) return;
    const total = parsedBook.chapters.length;
    if (appendedRange && appendedRange.start >= 1 && appendedRange.end <= total) {
      const rangeLen = appendedRange.end - appendedRange.start + 1;
      setDivideScope('range');
      setDivideFromCh(appendedRange.start);
      setDivideToCh(appendedRange.end);
      setDivideTargetCount(Math.max(rangeLen, rangeLen * 5));
      setDivideTitleStyle('sidestory');
    } else {
      setDivideScope('all');
      setDivideFromCh(1);
      setDivideToCh(total);
      setDivideTargetCount(Math.max(total, Math.min(300, total * 3)));
      setDivideTitleStyle('chapter');
    }
    setDivideMode('count');
    setDivideTargetWords(1500);
    setShowDivideModal(true);
  };

  const handleApplyDivideChapters = () => {
    if (!parsedBook) return;
    const total = parsedBook.chapters.length;
    const rangeStart = divideScope === 'all' ? 1 : Math.max(1, Math.min(divideFromCh, total));
    const rangeEnd = divideScope === 'all' ? total : Math.max(rangeStart, Math.min(divideToCh, total));
    const targetVal = divideMode === 'count' ? divideTargetCount : divideTargetWords;

    if (divideMode === 'count' && (!divideTargetCount || divideTargetCount < 1)) {
      toast.error('Please enter a valid target chapter count (1 or more)');
      return;
    }
    if (divideMode === 'words' && (!divideTargetWords || divideTargetWords < 200)) {
      toast.error('Words per chapter must be at least 200');
      return;
    }

    setPreSplitSnapshot({
      chapters: parsedBook.chapters.map((c) => ({ ...c, content: [...c.content] })),
      appendedRange: appendedRange ? { ...appendedRange } : null,
    });

    const divided = divideChaptersInRange(
      parsedBook.chapters,
      rangeStart,
      rangeEnd,
      divideMode,
      targetVal,
      divideTitleStyle
    );

    const resequenced = applyResequence(divided, freeChaptersLimit, false);
    const freeCount = resequenced.filter((c) => c.tier === 'free').length;
    const delta = resequenced.length - parsedBook.chapters.length;

    if (appendedRange) {
      setAppendedRange({
        ...appendedRange,
        end: Math.min(resequenced.length, Math.max(appendedRange.start, appendedRange.end + delta)),
      });
    }

    setParsedBook({
      ...parsedBook,
      chapters: resequenced,
      total_chapters: resequenced.length,
      free_chapters: freeCount,
      locked_chapters: resequenced.length - freeCount,
    });
    setPreviewIndex(null);
    setShowDivideModal(false);
    toast.success(`Divided Ch. ${rangeStart}–${rangeEnd}! Preview now has ${resequenced.length} chapters.`);
  };

  const handleUndoLastSplit = () => {
    if (!parsedBook || !preSplitSnapshot) return;
    const restored = applyResequence(preSplitSnapshot.chapters, freeChaptersLimit, false);
    const freeCount = restored.filter((c) => c.tier === 'free').length;
    setParsedBook({
      ...parsedBook,
      chapters: restored,
      total_chapters: restored.length,
      free_chapters: freeCount,
      locked_chapters: restored.length - freeCount,
    });
    setAppendedRange(preSplitSnapshot.appendedRange);
    setPreSplitSnapshot(null);
    toast.success(`Undid split — restored ${restored.length} chapters.`);
  };

  // 3. Confirm & Upload Parsed Novel to Site
  const handleConfirmUpload = async () => {
    if (!parsedBook || !parsedBook.title) {
      toast.error('Novel metadata is required');
      return;
    }
    if (parsedBook.chapters.length === 0) {
      toast.error('At least 1 chapter is required to upload.');
      return;
    }

    setIsUploading(true);
    const uploadToast = toast.loading(`Uploading "${parsedBook.title}" with ${parsedBook.chapters.length} chapters...`, { id: 'save-book' });

    try {
      const payload = {
        novel: {
          title: parsedBook.title,
          author: parsedBook.author || 'Korean Author',
          alternative_titles: parsedBook.alternative_titles || '',
          published_year: parsedBook.published_year || new Date().getFullYear().toString(),
          publishing_status: parsedBook.publishing_status || 'ongoing',
          description: parsedBook.description || '',
          cover_image: parsedBook.cover_image || `https://picsum.photos/seed/${encodeURIComponent(parsedBook.title)}/400/600`,
          genres: typeof parsedBook.genres === 'string' ? parsedBook.genres.split(',').map(g => g.trim()).filter(Boolean) : ['Fantasy']
        },
        chapters: parsedBook.chapters,
        freeChaptersCount: freeChaptersLimit
      };

      const res = await axios.post(`${API_URL}/admin/save-parsed-book`, payload, {
        timeout: 600000, // 10 minutes for large books (200-500+ chapters)
        headers: { 'Content-Type': 'application/json' }
      });

      toast.success(`Success! Created "${parsedBook.title}" with ${res.data.chaptersCount} chapters live!`, { id: 'save-book' });
      setUploadSuccess({
        novelId: res.data.novel.slug || res.data.novel._id,
        title: parsedBook.title,
        count: res.data.chaptersCount
      });
      setParsedBook(null);
      setFile(null);
      setAppendedRange(null);
      setPreSplitSnapshot(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err: any) {
      console.error(err);
      toast.error(err.response?.data?.message || 'Failed to upload novel to site', { id: 'save-book' });
    } finally {
      setIsUploading(false);
    }
  };

  // 4. Manual Text Import
  const handleManualImport = async () => {
    if (!manualTitle || !manualBulkText) {
      toast.error('Novel Title and Full Novel Text are required!');
      return;
    }

    setIsManualImporting(true);
    try {
      toast.loading('Creating novel metadata...', { id: 'manual-import' });
      const novelData = {
        title: manualTitle,
        alternative_titles: manualAltTitle,
        author: manualAuthor,
        published_year: manualYear,
        publishing_status: manualStatus,
        cover_image: manualCoverUrl || `https://picsum.photos/seed/${manualTitle}/400/600`,
        genres: manualGenres.split(',').map(g => g.trim()).filter(Boolean),
        description: manualDescription,
        total_chapters: 0,
        rating: 4.8
      };

      const novelRes = await axios.post(`${API_URL}/admin/novels`, novelData);
      const newNovelId = novelRes.data._id;

      toast.loading('Slicing chapters...', { id: 'manual-import' });
      const res = await axios.post(`${API_URL}/admin/import-chapters`, {
        novel_id: newNovelId,
        text: manualBulkText,
        delimiter: manualDelimiter
      }, { timeout: 300000 });

      toast.success(`Success! Created ${manualTitle} with ${res.data.count} chapters!`, { id: 'manual-import' });
      setManualTitle(''); setManualAltTitle(''); setManualAuthor(''); setManualYear(''); setManualCoverUrl(''); setManualGenres(''); setManualDescription(''); setManualBulkText('');
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Import failed', { id: 'manual-import' });
    } finally {
      setIsManualImporting(false);
    }
  };

  // Dynamic theme-adaptive styling
  const labelStyle: React.CSSProperties = { display: 'block', fontSize: '13px', fontWeight: '700', color: 'var(--text-secondary)', marginBottom: '6px' };
  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '10px 14px',
    borderRadius: '10px',
    background: 'var(--bg-card)',
    color: 'var(--text-primary)',
    border: '1.5px solid var(--border)',
    fontSize: '14px',
    outline: 'none',
    boxSizing: 'border-box'
  };

  return (
    <div style={{ maxWidth: '1100px', margin: '0 auto', paddingBottom: '60px', color: 'var(--text-primary)' }}>
      
      {/* Header */}
      <header style={{ marginBottom: '28px' }}>
        <h1 style={{ fontSize: '30px', fontWeight: '900', color: 'var(--text-primary)', letterSpacing: '-0.02em', marginBottom: '6px' }}>
          Novel & Chapter Importer
        </h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '15px' }}>
          Directly upload <strong>.epub</strong> or <strong>.pdf</strong> files. The system auto-scrapes book covers, titles, authors, synopsis, and extracts all chapters with <strong>50 chapters free</strong> and remaining locked at <strong>10 coins</strong>.
        </p>
      </header>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 sm:gap-3 mb-6 border-b pb-2.5" style={{ borderColor: 'var(--border)' }}>
        <button
          onClick={() => setActiveTab('smart')}
          style={{
            padding: '10px 18px',
            borderRadius: '10px',
            border: activeTab === 'smart' ? 'none' : '1px solid var(--border)',
            fontWeight: '800',
            fontSize: '13px',
            cursor: 'pointer',
            background: activeTab === 'smart' ? 'var(--accent-gradient)' : 'var(--bg-secondary)',
            color: activeTab === 'smart' ? '#ffffff' : 'var(--text-primary)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            boxShadow: activeTab === 'smart' ? '0 2px 10px rgba(142, 107, 175, 0.35)' : 'none'
          }}
        >
          <span>⚡</span> EPUB & PDF Auto-Importer
        </button>

        <button
          onClick={() => setActiveTab('manual')}
          style={{
            padding: '10px 18px',
            borderRadius: '10px',
            border: activeTab === 'manual' ? 'none' : '1px solid var(--border)',
            fontWeight: '800',
            fontSize: '13px',
            cursor: 'pointer',
            background: activeTab === 'manual' ? 'var(--accent-gradient)' : 'var(--bg-secondary)',
            color: activeTab === 'manual' ? '#ffffff' : 'var(--text-primary)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            boxShadow: activeTab === 'manual' ? '0 2px 10px rgba(142, 107, 175, 0.35)' : 'none'
          }}
        >
          <span>📝</span> Manual Text Paste Importer
        </button>
      </div>

      {/* SUCCESS BANNER */}
      {uploadSuccess && (
        <div
          className="rounded-2xl p-4 sm:p-6 mb-6 sm:mb-8 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-2"
          style={{
            backgroundColor: 'rgba(16, 185, 129, 0.1)',
            borderColor: '#10b981'
          }}
        >
          <div>
            <h3 style={{ fontSize: '18px', fontWeight: '800', color: '#10b981', marginBottom: '4px' }}>
              🎉 Novel Successfully Published!
            </h3>
            <p style={{ color: 'var(--text-primary)', fontSize: '14px', margin: 0 }}>
              <strong>{uploadSuccess.title}</strong> is now live on SegyeNovels with <strong>{uploadSuccess.count} chapters</strong> (50 Free, remainder 10 Coins).
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 w-full sm:w-auto">
            <Link
              href={`/novel/${uploadSuccess.novelId}`}
              target="_blank"
              style={{
                background: '#10b981',
                color: '#ffffff',
                padding: '10px 18px',
                borderRadius: '8px',
                fontWeight: '700',
                fontSize: '13px',
                textDecoration: 'none',
                textAlign: 'center'
              }}
              className="flex-1 sm:flex-none"
            >
              👁️ View Live
            </Link>
            <Link
              href="/admin/novels"
              style={{
                background: 'var(--bg-card)',
                color: 'var(--text-primary)',
                border: '1.5px solid #10b981',
                padding: '10px 18px',
                borderRadius: '8px',
                fontWeight: '700',
                fontSize: '13px',
                textDecoration: 'none',
                textAlign: 'center'
              }}
              className="flex-1 sm:flex-none"
            >
              📚 Manage
            </Link>
          </div>
        </div>
      )}

      {/* TAB 1: SMART EPUB / PDF IMPORTER */}
      {activeTab === 'smart' && (
        <div>
          {/* Upload Dropzone */}
          {!parsedBook && (
            <div style={{
              background: 'var(--bg-card)',
              border: '2px dashed var(--border)',
              borderRadius: '20px',
              padding: '48px 24px',
              textAlign: 'center',
              boxShadow: 'var(--shadow-sm)',
              marginBottom: '32px'
            }}>
              <div style={{ fontSize: '48px', marginBottom: '16px' }}>📖</div>
              <h2 style={{ fontSize: '20px', fontWeight: '800', color: 'var(--text-primary)', marginBottom: '8px' }}>
                Select an EPUB or PDF Novel File
              </h2>
              <p style={{ color: 'var(--text-secondary)', fontSize: '14px', maxWidth: '520px', margin: '0 auto 24px' }}>
                The scraper will read the internal book structure, extract the official cover, title, author, release year, synopsis, and slice all chapters cleanly.
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept=".epub,.pdf"
                onChange={handleFileChange}
                style={{ display: 'none' }}
                id="book-upload-input"
              />

              <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <label
                  htmlFor="book-upload-input"
                  style={{
                    background: 'var(--accent-gradient)',
                    color: '#ffffff',
                    padding: '12px 28px',
                    borderRadius: '10px',
                    fontWeight: '700',
                    fontSize: '15px',
                    cursor: 'pointer',
                    display: 'inline-block',
                    boxShadow: '0 4px 12px rgba(142, 107, 175, 0.35)'
                  }}
                >
                  📁 Browse EPUB / PDF File
                </label>

                {file && (
                  <button
                    onClick={handleParseFile}
                    disabled={isParsing}
                    style={{
                      background: '#10b981',
                      color: '#ffffff',
                      padding: '12px 28px',
                      borderRadius: '10px',
                      fontWeight: '800',
                      fontSize: '15px',
                      border: 'none',
                      cursor: isParsing ? 'not-allowed' : 'pointer',
                      boxShadow: '0 4px 12px rgba(16, 185, 129, 0.3)'
                    }}
                  >
                    {isParsing ? '⏳ Auto-Parsing Book...' : `⚡ Parse & Preview "${file.name}"`}
                  </button>
                )}
              </div>

              {file && (
                <div style={{ marginTop: '16px', fontSize: '13px', color: 'var(--text-primary)', fontWeight: '600' }}>
                  Selected: <strong>{file.name}</strong> ({(file.size / (1024 * 1024)).toFixed(2)} MB)
                </div>
              )}
            </div>
          )}

          {/* FINALIZING PREVIEW SCREEN */}
          {parsedBook && (
            <div
              className="rounded-2xl sm:rounded-3xl p-4 sm:p-6 lg:p-8 shadow-xs border"
              style={{
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border)'
              }}
            >
              
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b pb-4 mb-6 sm:mb-8" style={{ borderColor: 'var(--border)' }}>
                <div>
                  <span style={{ background: 'var(--accent-soft)', color: 'var(--accent)', fontSize: '11px', fontWeight: '800', padding: '4px 10px', borderRadius: '6px', textTransform: 'uppercase' }}>
                    Finalizing Preview ({parsedBook.format.toUpperCase()})
                  </span>
                  <h2 className="text-xl sm:text-2xl font-black mt-1.5 m-0" style={{ color: 'var(--text-primary)' }}>
                    Review Novel Metadata & Chapters
                  </h2>
                </div>
                
                <button
                  onClick={() => { setParsedBook(null); setFile(null); }}
                  className="px-3.5 py-2 rounded-lg font-bold text-xs cursor-pointer transition-colors shrink-0"
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border)'
                  }}
                >
                  ✕ Discard & Upload Another
                </button>
              </div>

              {/* Grid: Left Metadata / Right Stats & Chapters */}
              <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] xl:grid-cols-[320px_1fr] gap-6 lg:gap-8 mb-6 sm:mb-8">
                
                {/* Left: Cover & Metadata */}
                <div>
                  <label style={labelStyle}>Scraped Cover Artwork</label>
                  <div style={{
                    width: '100%',
                    aspectRatio: '2/3',
                    borderRadius: '12px',
                    overflow: 'hidden',
                    background: 'var(--bg-secondary)',
                    border: '1.5px solid var(--border)',
                    marginBottom: '12px',
                    boxShadow: 'var(--shadow-sm)'
                  }}>
                    {parsedBook.cover_image ? (
                      <img src={parsedBook.cover_image} alt={parsedBook.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '13px', flexDirection: 'column', gap: '8px' }}>
                        <span>🖼️</span> No cover found in file
                      </div>
                    )}
                  </div>

                  <div style={{ marginBottom: '14px' }}>
                    <label style={labelStyle}>Custom Cover URL (Optional)</label>
                    <input
                      type="text"
                      placeholder="https://... cover image link"
                      value={parsedBook.cover_image.startsWith('data:') ? '' : parsedBook.cover_image}
                      onChange={e => setParsedBook({ ...parsedBook, cover_image: e.target.value })}
                      style={inputStyle}
                    />
                  </div>

                  <div style={{ marginBottom: '14px' }}>
                    <label style={labelStyle}>Publishing Status</label>
                    <select
                      value={parsedBook.publishing_status}
                      onChange={e => setParsedBook({ ...parsedBook, publishing_status: e.target.value })}
                      style={inputStyle}
                    >
                      <option value="ongoing">Ongoing</option>
                      <option value="completed">Completed</option>
                      <option value="hiatus">Hiatus</option>
                    </select>
                  </div>

                  <div>
                    <label style={labelStyle}>Genres (comma-separated)</label>
                    <input
                      type="text"
                      value={parsedBook.genres}
                      onChange={e => setParsedBook({ ...parsedBook, genres: e.target.value })}
                      placeholder="Fantasy, Romance, Action"
                      style={inputStyle}
                    />
                  </div>
                </div>

                {/* Right: Text Fields & Chapters */}
                <div className="min-w-0">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                    <div>
                      <label style={labelStyle}>Novel Title *</label>
                      <input
                        type="text"
                        value={parsedBook.title}
                        onChange={e => setParsedBook({ ...parsedBook, title: e.target.value })}
                        style={{ ...inputStyle, fontWeight: '700', fontSize: '15px' }}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>Author Name *</label>
                      <input
                        type="text"
                        value={parsedBook.author}
                        onChange={e => setParsedBook({ ...parsedBook, author: e.target.value })}
                        style={inputStyle}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                    <div>
                      <label style={labelStyle}>Alternative Names / Subtitle</label>
                      <input
                        type="text"
                        value={parsedBook.alternative_titles || ''}
                        onChange={e => setParsedBook({ ...parsedBook, alternative_titles: e.target.value })}
                        placeholder="e.g. Original Korean Title"
                        style={inputStyle}
                      />
                    </div>
                    <div>
                      <label style={labelStyle}>Published Year</label>
                      <input
                        type="text"
                        value={parsedBook.published_year}
                        onChange={e => setParsedBook({ ...parsedBook, published_year: e.target.value })}
                        style={inputStyle}
                      />
                    </div>
                  </div>

                  <div style={{ marginBottom: '20px' }}>
                    <label style={labelStyle}>Synopsis / Description</label>
                    <textarea
                      rows={5}
                      value={parsedBook.description}
                      onChange={e => setParsedBook({ ...parsedBook, description: e.target.value })}
                      style={{ ...inputStyle, resize: 'vertical', lineHeight: '1.5' }}
                    />
                  </div>

                  {/* Adjustable Free Chapters Control + Locking Summary Cards */}
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5 mb-3 border"
                    style={{
                      backgroundColor: 'var(--bg-secondary)',
                      borderColor: 'var(--border)'
                    }}
                  >
                    <div className="flex items-center gap-2.5 flex-wrap text-xs sm:text-sm" style={{ color: 'var(--text-primary)' }}>
                      <span className="font-bold">Keep Free (Unlocked) Chapters:</span>
                      <input
                        type="number"
                        min={0}
                        max={parsedBook.chapters.length || 9999}
                        value={freeChaptersLimit}
                        onChange={(e) => handleFreeLimitChange(e.target.value)}
                        style={{ ...inputStyle, width: '88px', textAlign: 'center', fontWeight: '800', padding: '6px 8px' }}
                      />
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        (Default 50 · Ch. 1–{freeChaptersLimit} Free, Ch. {freeChaptersLimit + 1}+ locked at 10 coins)
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
                    <div
                      className="rounded-xl p-3.5 text-center border"
                      style={{
                        backgroundColor: 'var(--bg-secondary)',
                        borderColor: 'var(--border)'
                      }}
                    >
                      <span className="text-[11px] font-bold uppercase block" style={{ color: 'var(--text-muted)' }}>Total Chapters</span>
                      <div className="text-xl sm:text-2xl font-black mt-1" style={{ color: 'var(--text-primary)' }}>{parsedBook.chapters.length}</div>
                    </div>
                    <div
                      className="rounded-xl p-3.5 text-center border"
                      style={{
                        backgroundColor: 'rgba(16, 185, 129, 0.12)',
                        borderColor: 'rgba(16, 185, 129, 0.3)'
                      }}
                    >
                      <span className="text-[11px] font-extrabold uppercase block" style={{ color: '#10b981' }}>Free Chapters</span>
                      <div className="text-xl sm:text-2xl font-black mt-1" style={{ color: '#10b981' }}>
                        {parsedBook.free_chapters} <span className="text-xs font-semibold" style={{ color: '#059669' }}>({parsedBook.free_chapters > 0 ? `Ch 1 - ${parsedBook.free_chapters}` : 'None'})</span>
                      </div>
                    </div>
                    <div
                      className="rounded-xl p-3.5 text-center border"
                      style={{
                        backgroundColor: 'rgba(245, 158, 11, 0.12)',
                        borderColor: 'rgba(245, 158, 11, 0.3)'
                      }}
                    >
                      <span className="text-[11px] font-extrabold uppercase block" style={{ color: '#f59e0b' }}>Coin Locked (10 Coins)</span>
                      <div className="text-xl sm:text-2xl font-black mt-1" style={{ color: '#f59e0b' }}>
                        {parsedBook.locked_chapters} <span className="text-xs font-semibold" style={{ color: '#d97706' }}>({parsedBook.locked_chapters > 0 ? `Ch ${freeChaptersLimit + 1}+` : 'None'})</span>
                      </div>
                    </div>
                  </div>

                  {/* Chapter List Preview Header + Append / Divide / Undo / Add Buttons */}
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label style={{ ...labelStyle, marginBottom: 0 }}>Extracted Chapters ({parsedBook.chapters.length})</label>
                      {appendedRange && (
                        <span
                          className="text-[11px] font-bold px-2 py-0.5 rounded-md"
                          style={{
                            backgroundColor: 'rgba(59, 130, 246, 0.14)',
                            color: '#3b82f6',
                            border: '1px solid rgba(59, 130, 246, 0.3)',
                          }}
                        >
                          Added &quot;{appendedRange.fileName}&quot; (Ch. {appendedRange.start}–{appendedRange.end})
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={appendFileInputRef}
                        type="file"
                        accept=".epub,.pdf"
                        onChange={handleAppendFileChange}
                        style={{ display: 'none' }}
                      />
                      <button
                        type="button"
                        disabled={isAppending}
                        onClick={() => appendFileInputRef.current?.click()}
                        style={{
                          background: 'rgba(16, 185, 129, 0.14)',
                          color: '#10b981',
                          border: '1px solid rgba(16, 185, 129, 0.35)',
                          padding: '6px 12px',
                          borderRadius: '8px',
                          fontSize: '12px',
                          fontWeight: '800',
                          cursor: isAppending ? 'not-allowed' : 'pointer'
                        }}
                      >
                        {isAppending ? '⏳ Appending...' : '+ Append EPUB / PDF'}
                      </button>

                      <button
                        type="button"
                        onClick={openDivideModal}
                        style={{
                          background: 'rgba(245, 158, 11, 0.14)',
                          color: '#f59e0b',
                          border: '1px solid rgba(245, 158, 11, 0.35)',
                          padding: '6px 12px',
                          borderRadius: '8px',
                          fontSize: '12px',
                          fontWeight: '800',
                          cursor: 'pointer'
                        }}
                      >
                        ✂️ Divide Chapters
                      </button>

                      {preSplitSnapshot && (
                        <button
                          type="button"
                          onClick={handleUndoLastSplit}
                          style={{
                            background: 'var(--bg-secondary)',
                            color: 'var(--text-primary)',
                            border: '1px solid var(--border)',
                            padding: '6px 12px',
                            borderRadius: '8px',
                            fontSize: '12px',
                            fontWeight: '700',
                            cursor: 'pointer'
                          }}
                        >
                          ↩ Undo Split
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={openAddPreviewChapterModal}
                        style={{
                          background: 'var(--accent-gradient)',
                          color: '#ffffff',
                          border: 'none',
                          padding: '6px 14px',
                          borderRadius: '8px',
                          fontSize: '12px',
                          fontWeight: '800',
                          cursor: 'pointer'
                        }}
                      >
                        + Add Chapter
                      </button>
                    </div>
                  </div>
                  <div style={{
                    maxHeight: '280px',
                    overflowY: 'auto',
                    border: '1.5px solid var(--border)',
                    borderRadius: '12px',
                    background: 'var(--bg-card)'
                  }}>
                    {parsedBook.chapters.map((ch, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '10px 14px',
                          borderBottom: idx < parsedBook.chapters.length - 1 ? '1px solid var(--border-subtle)' : 'none',
                          background: 'var(--bg-card)'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <span style={{ fontSize: '12px', fontWeight: '800', color: 'var(--text-muted)', minWidth: '40px' }}>
                            #{ch.chapter_number}
                          </span>
                          <input
                            type="text"
                            value={ch.title}
                            onChange={(e) => {
                              const updated = [...parsedBook.chapters];
                              updated[idx].title = e.target.value;
                              setParsedBook({ ...parsedBook, chapters: updated });
                            }}
                            style={{
                              border: '1px solid transparent',
                              background: 'transparent',
                              fontWeight: '700',
                              fontSize: '13px',
                              color: 'var(--text-primary)',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              width: '280px'
                            }}
                            onFocus={e => e.currentTarget.style.border = '1px solid var(--border)'}
                            onBlur={e => e.currentTarget.style.border = '1px solid transparent'}
                          />
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                            ~{ch.wordCount} words
                          </span>

                          <span style={{
                            fontSize: '11px',
                            fontWeight: '800',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            background: ch.tier === 'free' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                            color: ch.tier === 'free' ? '#10b981' : '#f59e0b',
                            border: ch.tier === 'free' ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(245, 158, 11, 0.3)'
                          }}>
                            {ch.tier === 'free' ? 'FREE' : '10 COINS'}
                          </span>

                          <button
                            onClick={() => openInspectEditor(idx)}
                            style={{
                              background: 'var(--bg-secondary)',
                              color: 'var(--text-primary)',
                              border: '1px solid var(--border)',
                              padding: '4px 10px',
                              borderRadius: '6px',
                              fontSize: '12px',
                              fontWeight: '700',
                              cursor: 'pointer'
                            }}
                          >
                            Inspect / Edit
                          </button>

                          <button
                            onClick={() => handleDeleteParsedChapter(idx)}
                            title="Delete chapter and resequence"
                            style={{
                              background: 'rgba(239, 68, 68, 0.12)',
                              color: '#ef4444',
                              border: '1px solid rgba(239, 68, 68, 0.35)',
                              padding: '4px 10px',
                              borderRadius: '6px',
                              fontSize: '12px',
                              fontWeight: '700',
                              cursor: 'pointer'
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                </div>
              </div>

              {/* Bottom Confirm Bar */}
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-3 pt-5 border-t" style={{ borderColor: 'var(--border)' }}>
                <button
                  onClick={() => { setParsedBook(null); setFile(null); setAppendedRange(null); setPreSplitSnapshot(null); }}
                  className="w-full sm:w-auto py-3 px-6 rounded-xl font-bold text-sm cursor-pointer transition-colors"
                  style={{
                    backgroundColor: 'var(--bg-secondary)',
                    color: 'var(--text-primary)',
                    border: '1px solid var(--border)'
                  }}
                >
                  Cancel
                </button>

                <button
                  onClick={handleConfirmUpload}
                  disabled={isUploading}
                  className="w-full sm:w-auto text-white border-0 py-3 px-6 rounded-xl font-black text-sm cursor-pointer shadow-md disabled:opacity-50 transition-all flex items-center justify-center gap-2"
                  style={{
                    background: 'var(--accent-gradient)',
                    boxShadow: '0 4px 14px rgba(142, 107, 175, 0.35)'
                  }}
                >
                  {isUploading ? '🚀 Uploading Novel & Syncing Chapters...' : `🚀 Confirm & Upload "${parsedBook.title.slice(0, 22)}${parsedBook.title.length > 22 ? '...' : ''}" to Site`}
                </button>
              </div>

            </div>
          )}

        </div>
      )}

      {/* TAB 2: MANUAL TEXT IMPORT (Original Raw Paste Wizard) */}
      {activeTab === 'manual' && (
        <div
          className="rounded-2xl sm:rounded-3xl p-4 sm:p-6 lg:p-8 shadow-xs border"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border)'
          }}
        >
          <h2 style={{ fontSize: '18px', fontWeight: '800', color: 'var(--text-primary)', borderBottom: '2px solid var(--border)', paddingBottom: '12px', marginBottom: '24px' }}>
            Manual Text & Chapter Slicer
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
            <div>
              <label style={labelStyle}>Novel Name *</label>
              <input type="text" value={manualTitle} onChange={e => setManualTitle(e.target.value)} placeholder="e.g. Under the Oak Tree" style={inputStyle} />
            </div>
            <div>
              <label style={labelStyle}>Also Known As</label>
              <input type="text" value={manualAltTitle} onChange={e => setManualAltTitle(e.target.value)} placeholder="e.g. 상수리나무 아래" style={inputStyle} />
            </div>
            <div>
              <label style={labelStyle}>Author</label>
              <input type="text" value={manualAuthor} onChange={e => setManualAuthor(e.target.value)} placeholder="e.g. Sooji Kim" style={inputStyle} />
            </div>
            <div>
              <label style={labelStyle}>Published Year</label>
              <input type="text" value={manualYear} onChange={e => setManualYear(e.target.value)} placeholder="e.g. 2024" style={inputStyle} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
            <div>
              <label style={labelStyle}>Status</label>
              <select value={manualStatus} onChange={e => setManualStatus(e.target.value)} style={inputStyle}>
                <option value="ongoing">Ongoing</option>
                <option value="completed">Completed</option>
                <option value="hiatus">Hiatus</option>
              </select>
            </div>
            <div>
              <label style={labelStyle}>Cover Image URL</label>
              <input type="text" value={manualCoverUrl} onChange={e => setManualCoverUrl(e.target.value)} placeholder="https://..." style={inputStyle} />
            </div>
          </div>

          <div style={{ marginBottom: '20px' }}>
            <label style={labelStyle}>Genres (comma-separated)</label>
            <input type="text" value={manualGenres} onChange={e => setManualGenres(e.target.value)} placeholder="Fantasy, Romance, Drama" style={inputStyle} />
          </div>

          <div style={{ marginBottom: '20px' }}>
            <label style={labelStyle}>Novel Synopsis / Description</label>
            <textarea rows={4} value={manualDescription} onChange={e => setManualDescription(e.target.value)} placeholder="Write description here..." style={{ ...inputStyle, resize: 'vertical' }} />
          </div>

          <div style={{ marginBottom: '20px' }}>
            <label style={labelStyle}>Chapter Slicing Delimiter (Regex)</label>
            <input type="text" value={manualDelimiter} onChange={e => setManualDelimiter(e.target.value)} style={inputStyle} />
          </div>

          <div style={{ marginBottom: '28px' }}>
            <label style={labelStyle}>Full Novel Text (Paste all raw chapters)</label>
            <textarea rows={10} value={manualBulkText} onChange={e => setManualBulkText(e.target.value)} placeholder="Chapter 1: The Beginning...&#10;&#10;Chapter 2: The Journey..." style={{ ...inputStyle, resize: 'vertical' }} />
          </div>

          <button
            onClick={handleManualImport}
            disabled={isManualImporting}
            style={{
              background: 'var(--accent-gradient)',
              color: '#ffffff',
              border: 'none',
              padding: '14px 32px',
              borderRadius: '10px',
              fontWeight: '800',
              fontSize: '15px',
              cursor: isManualImporting ? 'not-allowed' : 'pointer',
              boxShadow: '0 4px 14px rgba(142, 107, 175, 0.35)'
            }}
          >
            {isManualImporting ? 'Creating Novel & Slicing...' : 'Publish Novel & Chapters'}
          </button>
        </div>
      )}

      {/* CHAPTER CONTENT INSPECTION & EDIT MODAL */}
      {parsedBook && previewIndex !== null && parsedBook.chapters[previewIndex] && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-5">
          <div
            className="rounded-2xl sm:rounded-3xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl border-2"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)'
            }}
          >
            <div className="p-4 sm:p-5 border-b flex justify-between items-center" style={{ borderColor: 'var(--border)' }}>
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider block" style={{ color: 'var(--accent)' }}>
                  Inspect &amp; Edit Chapter #{parsedBook.chapters[previewIndex].chapter_number}
                </span>
                <h3 className="text-base sm:text-lg font-black m-0 mt-0.5" style={{ color: 'var(--text-primary)' }}>
                  {editPreviewTitle || parsedBook.chapters[previewIndex].title}
                </h3>
              </div>
              <button
                onClick={() => setPreviewIndex(null)}
                className="border-0 rounded-full w-8 h-8 cursor-pointer font-bold flex items-center justify-center transition-colors"
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border)'
                }}
              >
                ✕
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto flex-1 text-xs sm:text-sm space-y-4" style={{ color: 'var(--text-primary)' }}>
              <div>
                <label style={labelStyle}>Chapter Title</label>
                <input
                  type="text"
                  value={editPreviewTitle}
                  onChange={(e) => setEditPreviewTitle(e.target.value)}
                  style={inputStyle}
                />
              </div>

              <div>
                <div className="flex justify-between items-center mb-1.5">
                  <label style={{ ...labelStyle, marginBottom: 0 }}>Chapter Content (Editable)</label>
                  <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                    ~{countWordsFromParagraphs(textToParagraphs(editPreviewText))} words
                  </span>
                </div>
                <textarea
                  rows={14}
                  value={editPreviewText}
                  onChange={(e) => setEditPreviewText(e.target.value)}
                  style={{ ...inputStyle, resize: 'vertical', lineHeight: '1.7', fontSize: '14px' }}
                />
              </div>
            </div>

            <div className="p-3 sm:p-4 border-t flex justify-end gap-2.5" style={{ borderColor: 'var(--border)' }}>
              <button
                onClick={() => setPreviewIndex(null)}
                className="py-2 px-5 rounded-lg font-bold text-xs cursor-pointer transition-colors"
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border)'
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleSaveInspectEdit}
                className="text-white border-0 py-2 px-5 rounded-lg font-bold text-xs cursor-pointer transition-colors"
                style={{ background: 'var(--accent-gradient)' }}
              >
                💾 Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SIMPLIFIED DIVIDE CHAPTERS MODAL */}
      {parsedBook && showDivideModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-5">
          <div
            className="rounded-2xl sm:rounded-3xl max-w-lg w-full flex flex-col shadow-2xl border-2"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)'
            }}
          >
            <div className="p-4 sm:p-5 border-b flex justify-between items-center" style={{ borderColor: 'var(--border)' }}>
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider block" style={{ color: '#f59e0b' }}>
                  Smart Chapter Splitter
                </span>
                <h3 className="text-base sm:text-lg font-black m-0 mt-0.5" style={{ color: 'var(--text-primary)' }}>
                  Divide Compressed Chapters
                </h3>
              </div>
              <button
                onClick={() => setShowDivideModal(false)}
                className="border-0 rounded-full w-8 h-8 cursor-pointer font-bold flex items-center justify-center transition-colors"
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border)'
                }}
              >
                ✕
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-5 text-xs sm:text-sm">
              {/* 1. Which chapters */}
              <div>
                <label style={labelStyle}>1. Which Chapters to Divide?</label>
                <div className="flex flex-wrap gap-2 mb-2.5">
                  <button
                    type="button"
                    onClick={() => setDivideScope('all')}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: '700',
                      cursor: 'pointer',
                      border: divideScope === 'all' ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                      background: divideScope === 'all' ? 'var(--accent)' : 'var(--bg-secondary)',
                      color: divideScope === 'all' ? '#fff' : 'var(--text-primary)',
                    }}
                  >
                    All Chapters (1–{parsedBook.chapters.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDivideScope('range');
                      if (appendedRange) {
                        setDivideFromCh(appendedRange.start);
                        setDivideToCh(appendedRange.end);
                      }
                    }}
                    style={{
                      padding: '8px 14px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: '700',
                      cursor: 'pointer',
                      border: divideScope === 'range' ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                      background: divideScope === 'range' ? 'var(--accent)' : 'var(--bg-secondary)',
                      color: divideScope === 'range' ? '#fff' : 'var(--text-primary)',
                    }}
                  >
                    {appendedRange
                      ? `Only Added File (Ch. ${appendedRange.start}–${appendedRange.end})`
                      : 'Specific Chapter Range'}
                  </button>
                </div>

                {divideScope === 'range' && (
                  <div
                    className="flex items-center gap-2 p-3 rounded-xl border"
                    style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border)' }}
                  >
                    <span className="font-semibold">From Ch.</span>
                    <input
                      type="number"
                      min={1}
                      max={parsedBook.chapters.length}
                      value={divideFromCh}
                      onChange={(e) => setDivideFromCh(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      style={{ ...inputStyle, width: '78px', textAlign: 'center', fontWeight: '800', padding: '6px' }}
                    />
                    <span className="font-semibold">to Ch.</span>
                    <input
                      type="number"
                      min={divideFromCh}
                      max={parsedBook.chapters.length}
                      value={divideToCh}
                      onChange={(e) => setDivideToCh(Math.max(divideFromCh, parseInt(e.target.value, 10) || divideFromCh))}
                      style={{ ...inputStyle, width: '78px', textAlign: 'center', fontWeight: '800', padding: '6px' }}
                    />
                  </div>
                )}
              </div>

              {/* 2. How to divide */}
              <div>
                <label style={labelStyle}>2. How to Divide?</label>
                <div className="grid grid-cols-2 gap-2 mb-3">
                  <button
                    type="button"
                    onClick={() => setDivideMode('count')}
                    style={{
                      padding: '8px 12px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: '700',
                      cursor: 'pointer',
                      border: divideMode === 'count' ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                      background: divideMode === 'count' ? 'var(--accent)' : 'var(--bg-secondary)',
                      color: divideMode === 'count' ? '#fff' : 'var(--text-primary)',
                    }}
                  >
                    Into Exact Chapters
                  </button>
                  <button
                    type="button"
                    onClick={() => setDivideMode('words')}
                    style={{
                      padding: '8px 12px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: '700',
                      cursor: 'pointer',
                      border: divideMode === 'words' ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                      background: divideMode === 'words' ? 'var(--accent)' : 'var(--bg-secondary)',
                      color: divideMode === 'words' ? '#fff' : 'var(--text-primary)',
                    }}
                  >
                    By Words / Chapter
                  </button>
                </div>

                {divideMode === 'count' ? (
                  <div className="flex items-center gap-3">
                    <span className="font-semibold">Divide selected into</span>
                    <input
                      type="number"
                      min={1}
                      max={2000}
                      value={divideTargetCount}
                      onChange={(e) => setDivideTargetCount(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      style={{ ...inputStyle, width: '100px', textAlign: 'center', fontWeight: '800' }}
                    />
                    <span className="font-semibold">chapters</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    <span className="font-semibold">Split every ~</span>
                    <input
                      type="number"
                      min={200}
                      step={100}
                      max={20000}
                      value={divideTargetWords}
                      onChange={(e) => setDivideTargetWords(Math.max(200, parseInt(e.target.value, 10) || 1500))}
                      style={{ ...inputStyle, width: '100px', textAlign: 'center', fontWeight: '800' }}
                    />
                    <span className="font-semibold">words</span>
                  </div>
                )}
              </div>

              {/* 3. Title style */}
              <div>
                <label style={labelStyle}>3. Title Format for Divided Chapters</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDivideTitleStyle('chapter')}
                    style={{
                      padding: '8px 12px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: '700',
                      cursor: 'pointer',
                      border: divideTitleStyle === 'chapter' ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                      background: divideTitleStyle === 'chapter' ? 'var(--accent)' : 'var(--bg-secondary)',
                      color: divideTitleStyle === 'chapter' ? '#fff' : 'var(--text-primary)',
                    }}
                  >
                    Chapter 1, 2, 3...
                  </button>
                  <button
                    type="button"
                    onClick={() => setDivideTitleStyle('sidestory')}
                    style={{
                      padding: '8px 12px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: '700',
                      cursor: 'pointer',
                      border: divideTitleStyle === 'sidestory' ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                      background: divideTitleStyle === 'sidestory' ? 'var(--accent)' : 'var(--bg-secondary)',
                      color: divideTitleStyle === 'sidestory' ? '#fff' : 'var(--text-primary)',
                    }}
                  >
                    Side Story 1, 2...
                  </button>
                </div>
              </div>

              <p className="text-[11px] m-0" style={{ color: 'var(--text-muted)' }}>
                Splits cleanly between paragraphs so sentences stay intact. You can click <strong>Undo Split</strong> right after if you want to try a different count.
              </p>
            </div>

            <div className="p-3 sm:p-4 border-t flex justify-end gap-2.5" style={{ borderColor: 'var(--border)' }}>
              <button
                onClick={() => setShowDivideModal(false)}
                className="py-2 px-5 rounded-lg font-bold text-xs cursor-pointer transition-colors"
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border)'
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleApplyDivideChapters}
                className="text-white border-0 py-2 px-5 rounded-lg font-bold text-xs cursor-pointer transition-colors"
                style={{ background: 'var(--accent-gradient)' }}
              >
                ✂️ Apply Split
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD CHAPTER TO PREVIEW MODAL */}
      {parsedBook && showAddPreviewModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-5">
          <div
            className="rounded-2xl sm:rounded-3xl max-w-3xl w-full max-h-[90vh] flex flex-col shadow-2xl border-2"
            style={{
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)'
            }}
          >
            <div className="p-4 sm:p-5 border-b flex justify-between items-center" style={{ borderColor: 'var(--border)' }}>
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider block" style={{ color: 'var(--accent)' }}>
                  Preview Chapter Editor
                </span>
                <h3 className="text-base sm:text-lg font-black m-0 mt-0.5" style={{ color: 'var(--text-primary)' }}>
                  Add New Chapter to Preview
                </h3>
              </div>
              <button
                onClick={() => setShowAddPreviewModal(false)}
                className="border-0 rounded-full w-8 h-8 cursor-pointer font-bold flex items-center justify-center transition-colors"
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border)'
                }}
              >
                ✕
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto flex-1 text-xs sm:text-sm space-y-4">
              <div
                className="p-3.5 rounded-xl border"
                style={{ backgroundColor: 'var(--bg-secondary)', borderColor: 'var(--border)' }}
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                  <div>
                    <label style={labelStyle}>Insert Position</label>
                    <div className="flex flex-wrap gap-2">
                      {[
                        { id: 'top' as const, label: 'Top (Ch. 1)' },
                        { id: 'between' as const, label: 'In Between' },
                        { id: 'last' as const, label: `Last (Ch. ${parsedBook.chapters.length + 1})` }
                      ].map((opt) => {
                        const active = addPreviewMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              const total = parsedBook.chapters.length;
                              const nextPos = opt.id === 'top'
                                ? 1
                                : opt.id === 'last'
                                  ? total + 1
                                  : Math.min(Math.max(2, addPreviewPos || 2), total + 1);
                              setAddPreviewMode(opt.id);
                              setAddPreviewPos(nextPos);
                              if (/^(?:Chapter|Ch\.?)\s+\d+$/i.test(addPreviewTitle.trim())) {
                                setAddPreviewTitle(`Chapter ${nextPos}`);
                              } else {
                                setAddPreviewTitle(syncChapterTitleNumber(addPreviewTitle, nextPos));
                              }
                            }}
                            style={{
                              padding: '6px 12px',
                              borderRadius: '8px',
                              fontSize: '12px',
                              fontWeight: '700',
                              cursor: 'pointer',
                              border: active ? '1.5px solid var(--accent)' : '1px solid var(--border)',
                              background: active ? 'var(--accent)' : 'var(--bg-card)',
                              color: active ? '#fff' : 'var(--text-primary)'
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {addPreviewMode === 'between' && (
                    <div>
                      <label style={labelStyle}>Insert At Chapter # (1 to {parsedBook.chapters.length + 1})</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          max={parsedBook.chapters.length + 1}
                          value={addPreviewPos}
                          onChange={(e) => {
                            const raw = parseInt(e.target.value, 10);
                            const maxPos = parsedBook.chapters.length + 1;
                            const clamped = isNaN(raw) ? 1 : Math.max(1, Math.min(raw, maxPos));
                            setAddPreviewPos(clamped);
                            if (/^(?:Chapter|Ch\.?)\s+\d+$/i.test(addPreviewTitle.trim())) {
                              setAddPreviewTitle(`Chapter ${clamped}`);
                            } else {
                              setAddPreviewTitle(syncChapterTitleNumber(addPreviewTitle, clamped));
                            }
                          }}
                          style={{ ...inputStyle, width: '100px', fontWeight: '800', textAlign: 'center' }}
                        />
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          {addPreviewPos <= parsedBook.chapters.length
                            ? `Shifts Ch. ${addPreviewPos}+ forward`
                            : 'Appends at end'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label style={labelStyle}>Chapter Title</label>
                  <input
                    type="text"
                    value={addPreviewTitle}
                    onChange={(e) => setAddPreviewTitle(e.target.value)}
                    placeholder={`Chapter ${addPreviewPos}`}
                    style={inputStyle}
                  />
                </div>

                <label className="flex items-center gap-2 mt-3 text-xs cursor-pointer select-none" style={{ color: 'var(--text-secondary)' }}>
                  <input
                    type="checkbox"
                    checked={addPreviewSyncTitles}
                    onChange={(e) => setAddPreviewSyncTitles(e.target.checked)}
                  />
                  <span>Auto-resequence &quot;Chapter X&quot; numbers in subsequent titles</span>
                </label>
              </div>

              <div>
                <label style={labelStyle}>Chapter Content</label>
                <textarea
                  rows={12}
                  value={addPreviewText}
                  onChange={(e) => setAddPreviewText(e.target.value)}
                  placeholder="Write or paste chapter paragraphs here..."
                  style={{ ...inputStyle, resize: 'vertical', lineHeight: '1.7', fontSize: '14px' }}
                />
              </div>
            </div>

            <div className="p-3 sm:p-4 border-t flex justify-end gap-2.5" style={{ borderColor: 'var(--border)' }}>
              <button
                onClick={() => setShowAddPreviewModal(false)}
                className="py-2 px-5 rounded-lg font-bold text-xs cursor-pointer transition-colors"
                style={{
                  backgroundColor: 'var(--bg-secondary)',
                  color: 'var(--text-primary)',
                  border: '1px solid var(--border)'
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleAddPreviewChapter}
                className="text-white border-0 py-2 px-5 rounded-lg font-bold text-xs cursor-pointer transition-colors"
                style={{ background: 'var(--accent-gradient)' }}
              >
                + Insert Chapter
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
