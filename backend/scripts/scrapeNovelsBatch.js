/**
 * scrapeNovelsBatch.js (Direct MongoDB + Cloudflare R2)
 *
 * Scrapes all 19 missing popular Korean web novels from novelphoenix.net & novelphoenix.com,
 * uploads cover artwork + chapter payloads directly to Cloudflare R2,
 * creates complete Novel & Chapter documents in MongoDB with clean slugs,
 * and sets backdated createdAt/updatedAt (8–9 months ago) so they do not appear in
 * Recently Updated or New Arrivals, while growing older dynamically with TimeAgo.
 */

const mongoose = require('mongoose');
const cheerio = require('cheerio');
require('dotenv').config();

const Novel = require('../models/Novel');
const Chapter = require('../models/Chapter');
const { uploadImage, uploadChapterContent } = require('../utils/r2Service');
const { cleanParagraphArray } = require('../utils/textCleaner');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// 19 missing Korean novels (Tomb Raider King skipped — already on SegyeNovels as "TRK")
const NOVELS_TO_SCRAPE = [
  // ── Completed ──────────────────────────────────────────────────────────────
  {
    source: 'net',
    url: 'https://novelphoenix.net/overgeared.html',
    title: 'Overgeared',
    alternative_titles: '템빨, Temppal, Item Effect',
    published_year: '2014',
    author: 'Park Saenal',
    publishing_status: 'completed',
    fallbackGenres: ['Action', 'Adventure', 'Comedy', 'Fantasy', 'Sci-fi', 'Game']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/second-life-ranker.html',
    title: 'Second Life Ranker',
    alternative_titles: '두 번 사는 랭커, Ranker Who Lives Twice, Ranker Who Lives A Second Time',
    published_year: '2019',
    author: 'Sadoyeon (사도연)',
    publishing_status: 'completed',
    fallbackGenres: ['Action', 'Adventure', 'Fantasy', 'Drama', 'Supernatural']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/the-legendary-moonlight-sculptor.html',
    title: 'The Legendary Moonlight Sculptor',
    alternative_titles: '달빛조각사, Dalbit Jogaksa, LMS',
    published_year: '2007',
    author: 'Nam Hee-sung',
    publishing_status: 'completed',
    fallbackGenres: ['Action', 'Adventure', 'Comedy', 'Fantasy', 'Sci-fi', 'VRMMO']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/damn-reincarnation.html',
    title: 'Damn Reincarnation',
    alternative_titles: '빌어먹을 환생, Damned Reincarnation',
    published_year: '2021',
    author: 'Mogma (목마)',
    publishing_status: 'completed',
    fallbackGenres: ['Action', 'Adventure', 'Fantasy', 'Reincarnation', 'Harem']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/sss-class-suicide-hunter.html',
    title: 'SSS-Class Suicide Hunter',
    alternative_titles: 'SSS급 죽어야 사는 헌터, SSS-Class Revival Hunter, SSS급 자살헌터',
    published_year: '2018',
    author: 'Shin Noah (신노아)',
    publishing_status: 'completed',
    fallbackGenres: ['Action', 'Fantasy', 'Regression', 'Drama', 'Romance']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/the-novels-extra.html',
    title: "The Novel's Extra",
    alternative_titles: '소설 속 엑스트라, Soseol Sok Ekseuteura',
    published_year: '2018',
    author: 'Jee Gab-song (지갑송)',
    publishing_status: 'completed',
    fallbackGenres: ['Action', 'Adventure', 'Fantasy', 'Academy', 'Harem']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/seoul-stations-necromancer.html',
    title: "Seoul Station's Necromancer",
    alternative_titles: '서울역 네크로맨서, SSN',
    published_year: '2016',
    author: 'Jin Seol-woo (진설우)',
    publishing_status: 'completed',
    fallbackGenres: ['Action', 'Fantasy', 'Supernatural', 'Dungeon']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/dungeon-defense.html',
    title: 'Dungeon Defense',
    alternative_titles: '던전 디펜스, Deonjeon Dipenseu',
    published_year: '2015',
    author: 'Yoo Heonhwa (유헌화)',
    publishing_status: 'completed',
    fallbackGenres: ['Dark Fantasy', 'Psychological', 'Strategy', 'Harem', 'Drama']
  },
  {
    source: 'com',
    url: 'https://novelphoenix.com/novel/the-greatest-estate-designer',
    title: 'The Greatest Estate Developer',
    alternative_titles: '역대급 영지 설계사, The Greatest Estate Designer, The World’s Best Engineer',
    published_year: '2019',
    author: 'Moon Baek-kyung (문백경)',
    publishing_status: 'completed',
    fallbackGenres: ['Comedy', 'Fantasy', 'Adventure', 'Isekai', 'Slice of Life']
  },

  // ── Ongoing ────────────────────────────────────────────────────────────────
  {
    source: 'net',
    url: 'https://novelphoenix.net/regressor-instruction-manual.html',
    title: 'Regressor Instruction Manual',
    alternative_titles: '회귀자 사용설명서, Hoegwija Sayongseolmyeongseo',
    published_year: '2019',
    author: 'Heuk-jeok (흙수저)',
    publishing_status: 'ongoing',
    fallbackGenres: ['Action', 'Comedy', 'Fantasy', 'Psychological', 'Harem']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/return-of-the-mount-hua-sect.html',
    title: 'Return of the Mount Hua Sect',
    alternative_titles: '화산귀환, Blossoming Blade, Return of the Blossoming Blade',
    published_year: '2019',
    author: 'Biga (비가)',
    publishing_status: 'ongoing',
    fallbackGenres: ['Action', 'Martial Arts', 'Comedy', 'Reincarnation', 'Adventure']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/trash-of-the-counts-family.html',
    title: "Trash of the Count's Family",
    alternative_titles: "백작가의 망나니가 되었다, Lout of Count's Family",
    published_year: '2018',
    author: 'Yoo Ryeo Han (유려한)',
    publishing_status: 'ongoing',
    fallbackGenres: ['Action', 'Adventure', 'Comedy', 'Fantasy', 'Isekai']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/surviving-the-game-as-a-barbarian.html',
    title: 'Surviving the Game as a Barbarian',
    alternative_titles: '게임 속 바바리안으로 살아남기, Geim Sok Babarianeuro Saranamgi',
    published_year: '2020',
    author: 'Jeong Yun-gang (정윤강)',
    publishing_status: 'ongoing',
    fallbackGenres: ['Action', 'Adventure', 'Fantasy', 'Isekai', 'Dark Fantasy']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/the-s-classes-that-i-raised.html',
    title: 'The S-Classes That I Raised',
    alternative_titles: '내가 키운 S급들, My S-Class Hunters',
    published_year: '2018',
    author: 'Geunseo (근서)',
    publishing_status: 'ongoing',
    fallbackGenres: ['Action', 'Adventure', 'Comedy', 'Fantasy', 'Supernatural']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/swordmasters-youngest-son.html',
    title: "Swordmaster's Youngest Son",
    alternative_titles: '검술명가 막내아들, Geomsulmyeongga Maknaeadeul',
    published_year: '2019',
    author: 'Emperor Penguin (황제펭귄)',
    publishing_status: 'ongoing',
    fallbackGenres: ['Action', 'Adventure', 'Fantasy', 'Regression']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/leveling-with-the-gods.html',
    title: 'Leveling Up with the Gods',
    alternative_titles: '신과 함께 레벨업, Leveling with the Gods',
    published_year: '2020',
    author: 'Black Ajin (흑아인)',
    publishing_status: 'ongoing',
    fallbackGenres: ['Action', 'Adventure', 'Fantasy', 'Regression']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/remarried-empress.html',
    title: 'Remarried Empress',
    alternative_titles: '재혼 황후, The Remarried Empress, Jaehon Hwanghu',
    published_year: '2018',
    author: 'Alphatart (알파타르트)',
    publishing_status: 'ongoing',
    fallbackGenres: ['Romance', 'Drama', 'Fantasy', 'Historical', 'Josei']
  },
  {
    source: 'com',
    url: 'https://novelphoenix.com/novel/pick-me-up',
    title: 'Pick Me Up, Infinite Gacha',
    alternative_titles: '픽미업!, Pick Me Up!',
    published_year: '2020',
    author: 'Hermod (헤르모드)',
    publishing_status: 'ongoing',
    fallbackGenres: ['Action', 'Adventure', 'Fantasy', 'Dark Fantasy', 'Game']
  },
  {
    source: 'net',
    url: 'https://novelphoenix.net/the-legend-of-the-northern-blade.html',
    title: 'The Legend of the Northern Blade',
    alternative_titles: '북검전기, Bukgeomjeongi, Legend of the Northern Blade',
    published_year: '2014',
    author: 'Woo-Gak (우각)',
    publishing_status: 'ongoing',
    fallbackGenres: ['Action', 'Martial Arts', 'Adventure', 'Drama']
  }
];

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function fetchWithRetry(url, options = {}, retries = 5) {
  for (let i = 0; i < retries; i++) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25000);
      const res = await fetch(url, {
        ...options,
        headers: { 'User-Agent': UA, ...(options.headers || {}) },
        signal: controller.signal
      });
      clearTimeout(timeout);
      if (res.status === 429) {
        const waitMs = 6000 * (i + 1);
        await sleep(waitMs);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res;
    } catch (err) {
      if (i === retries - 1) throw err;
      await sleep(1000 * (i + 1));
    }
  }
}

async function fetchCoverBuffer(coverUrl, referer) {
  if (!coverUrl) return null;
  try {
    const res = await fetchWithRetry(coverUrl, { headers: { Referer: referer } }, 3);
    const contentType = (res.headers.get('content-type') || 'image/jpeg').split(';')[0];
    if (!contentType.startsWith('image/')) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length < 1000) return null;
    const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
    return { buffer, contentType, ext };
  } catch (err) {
    console.warn(`  ⚠️ Cover download failed (${coverUrl}):`, err.message);
    return null;
  }
}

function cleanDescription(text) {
  if (!text) return '';
  return text
    .replace(/\r?\n|\r/g, '\n')
    .replace(/Read\s+.*?\s+novel\s+in\s+English\s+on\s+NovelPhoenix\.?/gi, '')
    .replace(/\d+\.\d+\s*\/\s*5\s*\(\s*\d+\s*votes?\s*\)\s*Rate this novel[\s\S]*?SUMMARY\s*/i, '')
    .replace(/^Summary\s*/i, '')
    .replace(/NovelPhoenix/gi, 'SegyeNovels')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function cleanChapterParagraphs($, containerSelector) {
  const container = $(containerSelector).first();
  if (!container.length) return [];

  container.find('script, style, iframe, ins, .ads, [class*="ad-"], [id*="ad-"], .nf-ads, [data-chapter-ad], a[href*="novelphoenix"]').remove();

  let paragraphs = container.find('p')
    .map((_, el) => $(el).text().replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim())
    .get()
    .filter(p =>
      p.length > 0 &&
      !/^(read (more )?(chapters )?(at|on)|source:|novelphoenix|translated by|join our discord|if you find any errors)/i.test(p)
    );

  if (paragraphs.length < 2) {
    container.find('br').replaceWith('\n');
    const raw = container.text();
    paragraphs = raw
      .split(/\r?\n+/)
      .map(p => p.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim())
      .filter(p => p.length > 0 && !/novelphoenix/i.test(p));
  }

  return cleanParagraphArray(paragraphs).paragraphs;
}

function cleanChapterTitle(rawTitle, chNum) {
  if (!rawTitle) return `Chapter ${chNum}`;
  let t = rawTitle
    .replace(/\u00a0/g, ' ')
    .replace(/\d+\s+(?:minutes?|hours?|days?|weeks?|months?|years?)\s+ago$/i, '')
    .replace(/^Ch\.\s*\d+\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t || /^chapter$/i.test(t) || /^ch\.?$/i.test(t)) return `Chapter ${chNum}`;
  if (!/^(chapter|prologue|epilogue|side story|vol|afterword|intermission)/i.test(t)) {
    t = `Chapter ${chNum}: ${t}`;
  }
  return t;
}

async function scrapeFromNet(entry) {
  const res = await fetchWithRetry(entry.url);
  const html = await res.text();
  const $ = cheerio.load(html);

  let ld = {};
  try {
    ld = JSON.parse($('script[type="application/ld+json"]').first().html() || '{}');
  } catch {}

  let author = entry.author;
  let genres = [];
  let status = entry.publishing_status;
  $('.m-imgtxt .txt .item').each((_, el) => {
    const label = ($(el).find('span').attr('title') || '').toLowerCase();
    const val = $(el).find('.right').text().replace(/\s+/g, ' ').trim();
    if (label.includes('author') && val && !/no name|unknown/i.test(val)) author = val;
    if (label.includes('genre') && val) {
      genres = val.split(',').map(g => g.trim()).filter(g => g && !/^korean$/i.test(g));
    }
    if (label.includes('status') && val && /completed/i.test(val)) {
      status = 'completed';
    }
  });

  if (genres.length === 0 && Array.isArray(ld.genre)) genres = ld.genre;
  if (genres.length === 0) genres = entry.fallbackGenres;

  const rawDesc = $('.m-desc .inner').text() || ld.description || '';
  const description = cleanDescription(rawDesc);

  let coverSrc = $('.m-imgtxt .pic img').attr('src') || ld.image || '';
  if (coverSrc.startsWith('/')) coverSrc = `https://novelphoenix.net${coverSrc}`;

  const novelId = html.match(/data-novel-id=["'](\d+)["']/i)?.[1];
  if (!novelId) throw new Error(`Could not find data-novel-id on ${entry.url}`);

  const optRes = await fetchWithRetry(`https://novelphoenix.net/ajax-chapter-option?novelId=${novelId}`, {
    headers: { 'X-Requested-With': 'XMLHttpRequest' }
  });
  const $opt = cheerio.load(await optRes.text());
  const chapterUrls = $opt('option').map((_, el) => ({
    url: $opt(el).attr('value')?.startsWith('http')
      ? $opt(el).attr('value')
      : `https://novelphoenix.net${$opt(el).attr('value')}`,
    rawTitle: $opt(el).text().trim()
  })).get().filter(c => c.url);

  return {
    meta: {
      title: entry.title,
      author,
      alternative_titles: entry.alternative_titles,
      published_year: entry.published_year,
      publishing_status: status,
      genres: [...new Set(genres)],
      description,
      coverUrl: coverSrc
    },
    chapterUrls
  };
}

async function scrapeFromCom(entry) {
  const res = await fetchWithRetry(entry.url);
  const html = await res.text();
  const $ = cheerio.load(html);

  let author = entry.author;
  const infoText = $('.novel-info, .author, [class*="author"]').text();
  const authMatch = infoText.match(/Author:\s*([^\n\r]+)/i);
  if (authMatch && authMatch[1].trim() && !/no name|unknown/i.test(authMatch[1])) {
    const cleanA = authMatch[1].replace(/RANK.*/i, '').replace(/\s+/g, ' ').trim();
    if (cleanA.length > 1 && cleanA.length < 60) author = cleanA;
  }

  let genres = $('a[href*="/genre/"], .categories a, [class*="genre"] a')
    .map((_, el) => $(el).text().trim())
    .get()
    .filter(Boolean);
  genres = [...new Set(genres)];
  if (genres.length === 0) genres = entry.fallbackGenres;

  const rawDesc = $('.summary').text() || $('meta[name="description"]').attr('content') || '';
  const description = cleanDescription(rawDesc);

  let coverSrc = $('.summary_image img, .novel-cover img, .cover img').first().attr('src')
    || $('meta[property="og:image"]').attr('content') || '';
  if (coverSrc.startsWith('/')) coverSrc = `https://novelphoenix.com${coverSrc}`;

  const p1Res = await fetchWithRetry(`${entry.url}/chapters?page=1`);
  const $p1 = cheerio.load(await p1Res.text());
  const pageNums = $p1('a[href*="?page="]')
    .map((_, el) => Number(($p1(el).attr('href') || '').match(/page=(\d+)/)?.[1] || 0))
    .get();
  const maxPage = pageNums.length ? Math.max(...pageNums) : 1;

  const extractLinksFromPage = ($p) => {
    const seen = new Set();
    const list = [];
    const anchors = $p('.chapter-list a[href*="/chapter-"]').length
      ? $p('.chapter-list a[href*="/chapter-"]')
      : $p('main a[href*="/chapter-"], ul.list-chapter a[href*="/chapter-"], a[href*="/chapter-"]');

    anchors.each((_, el) => {
      const href = $p(el).attr('href') || '';
      if (!href.includes('/chapter-') || href.includes('?page=')) return;
      const fullUrl = href.startsWith('http') ? href : `https://novelphoenix.com${href}`;
      if (seen.has(fullUrl)) return;
      seen.add(fullUrl);
      list.push({ url: fullUrl, rawTitle: $p(el).text().trim() });
    });
    return list;
  };

  const chapterUrls = extractLinksFromPage($p1);
  for (let p = 2; p <= maxPage; p++) {
    await sleep(300);
    const pr = await fetchWithRetry(`${entry.url}/chapters?page=${p}`);
    chapterUrls.push(...extractLinksFromPage(cheerio.load(await pr.text())));
  }

  const uniqueMap = new Map();
  for (const item of chapterUrls) {
    if (!uniqueMap.has(item.url)) uniqueMap.set(item.url, item);
  }
  const sorted = [...uniqueMap.values()].sort((a, b) => {
    const na = Number(a.url.match(/chapter-(\d+)/i)?.[1] || 0);
    const nb = Number(b.url.match(/chapter-(\d+)/i)?.[1] || 0);
    return na - nb;
  });

  return {
    meta: {
      title: entry.title,
      author,
      alternative_titles: entry.alternative_titles,
      published_year: entry.published_year,
      publishing_status: entry.publishing_status,
      genres,
      description,
      coverUrl: coverSrc
    },
    chapterUrls: sorted
  };
}

async function fetchSingleChapter(source, item, chNum, selector) {
  const res = await fetchWithRetry(item.url, {}, 5);
  const $ = cheerio.load(await res.text());
  const paras = cleanChapterParagraphs($, selector);
  const pageH = ($('.chapter-title, .chr-title, h1, .tit').first().text() || '').trim();
  const title = cleanChapterTitle(item.rawTitle || pageH, chNum);
  return {
    chapter_number: chNum,
    title,
    content: paras.length > 0 ? paras : [`[Chapter ${chNum}]`]
  };
}

async function fetchAllChaptersComplete(source, chapterUrls) {
  const results = new Array(chapterUrls.length).fill(null);
  const selector = source === 'net' ? '.txt' : '#content, #chapter-container';
  // .net handles 18 concurrency without 429; .com rate limits aggressively so use concurrency 3 + pause
  const concurrency = source === 'net' ? 18 : 3;
  const delayMs = source === 'net' ? 0 : 350;
  const failedIndices = [];

  for (let i = 0; i < chapterUrls.length; i += concurrency) {
    const slice = chapterUrls.slice(i, i + concurrency);
    await Promise.all(slice.map(async (item, idxInSlice) => {
      const globalIdx = i + idxInSlice;
      const chNum = globalIdx + 1;
      try {
        results[globalIdx] = await fetchSingleChapter(source, item, chNum, selector);
      } catch (err) {
        failedIndices.push(globalIdx);
      }
    }));
    if (delayMs > 0) await sleep(delayMs);
    if ((i + concurrency) % 200 === 0 || i + concurrency >= chapterUrls.length) {
      process.stdout.write(`    Fetched ${Math.min(i + concurrency, chapterUrls.length)}/${chapterUrls.length} (retries queued: ${failedIndices.length})\r`);
    }
  }
  console.log('');

  // Slow sequential recovery pass for any chapter that failed initial pass
  if (failedIndices.length > 0) {
    console.log(`    Recovering ${failedIndices.length} failed chapters slowly...`);
    for (const globalIdx of failedIndices) {
      await sleep(1500);
      try {
        results[globalIdx] = await fetchSingleChapter(source, chapterUrls[globalIdx], globalIdx + 1, selector);
      } catch (err) {
        console.warn(`    ⚠️ Permanently failed Ch ${globalIdx + 1}: ${err.message}`);
      }
    }
  }

  const missingCount = results.filter(r => r === null).length;
  if (missingCount > Math.max(5, Math.floor(chapterUrls.length * 0.02))) {
    throw new Error(`Too many chapters failed (${missingCount}/${chapterUrls.length}). Aborting save to prevent partial novel.`);
  }

  return results.filter(Boolean).map((ch, idx) => ({
    ...ch,
    chapter_number: idx + 1
  }));
}

function getBackdatedTimestamps8to9MonthsAgo() {
  const daysBack = 243 + Math.random() * 29; // ~8 to 9 months ago
  const createdAt = new Date(Date.now() - daysBack * 86400 * 1000);
  const updatedAt = new Date(createdAt.getTime() + (1 + Math.random() * 2) * 86400 * 1000);
  return { createdAt, updatedAt };
}

async function saveNovelDirectToMongoAndR2(meta, chapters, entryUrl) {
  const { createdAt, updatedAt } = getBackdatedTimestamps8to9MonthsAgo();

  // 1. Create Novel instance first so we have novel._id for R2 keys + unique slug from pre-save hook
  const novel = new Novel({
    title: meta.title,
    author: meta.author,
    description: meta.description,
    cover_image: meta.coverUrl || `https://picsum.photos/seed/${encodeURIComponent(meta.title)}/400/600`,
    published_year: meta.published_year,
    alternative_titles: meta.alternative_titles,
    publishing_status: meta.publishing_status,
    genres: meta.genres,
    tags: [],
    status: 'approved',
    is_hidden: false,
    total_chapters: chapters.length,
    rating: 4.8,
    ratings_count: 1,
    views: 0,
    reads: 0
  });

  // Upload cover directly to Cloudflare R2
  const coverObj = await fetchCoverBuffer(meta.coverUrl, entryUrl);
  if (coverObj) {
    try {
      const coverKey = `novels/${novel._id}/cover_${Date.now()}.${coverObj.ext}`;
      const cdnUrl = await uploadImage(coverKey, coverObj.buffer, coverObj.contentType);
      if (cdnUrl) novel.cover_image = cdnUrl;
    } catch (e) {
      console.warn('  ⚠️ Cover R2 upload failed, keeping source URL:', e.message);
    }
  }

  await novel.save();

  // 2. Upload all chapters to Cloudflare R2 in parallel chunks of 50
  const r2Concurrency = 50;
  const r2Keys = new Array(chapters.length).fill(null);
  for (let i = 0; i < chapters.length; i += r2Concurrency) {
    const slice = chapters.slice(i, i + r2Concurrency);
    await Promise.all(slice.map(async (ch, idxInSlice) => {
      const gIdx = i + idxInSlice;
      try {
        r2Keys[gIdx] = await Promise.race([
          uploadChapterContent(novel._id.toString(), ch.chapter_number, ch.content),
          new Promise((_, rej) => setTimeout(() => rej(new Error('R2 timeout')), 10000))
        ]);
      } catch {
        r2Keys[gIdx] = null;
      }
    }));
  }

  // 3. Insert Chapter documents in MongoDB (first 50 free, 51+ coin locked, backdated timestamps)
  const chapterDocs = chapters.map((ch, idx) => {
    const isFree = ch.chapter_number <= 50;
    const r2Key = r2Keys[idx];
    return {
      novel_id: novel._id,
      chapter_number: ch.chapter_number,
      title: ch.title,
      content: r2Key ? null : ch.content,
      r2_key: r2Key,
      tier: isFree ? 'free' : 'coin',
      is_locked: !isFree,
      price: isFree ? 0 : 10,
      createdAt,
      updatedAt
    };
  });

  // Insert in chunks of 500 for smooth Atlas writes
  for (let i = 0; i < chapterDocs.length; i += 500) {
    await Chapter.collection.insertMany(chapterDocs.slice(i, i + 500));
  }

  // 4. Backdate Novel createdAt & updatedAt cleanly (bypassing Mongoose timestamps hook)
  await Novel.collection.updateOne(
    { _id: novel._id },
    { $set: { total_chapters: chapterDocs.length, createdAt, updatedAt } }
  );

  return { _id: novel._id, slug: novel.slug, createdAt, updatedAt, cover: novel.cover_image };
}

async function main() {
  const onlyArg = process.argv.find(a => a.startsWith('--only='))?.split('=')[1];
  await mongoose.connect(process.env.MONGO_URI);
  console.log('✅ Connected directly to MongoDB Atlas');

  const existing = await Novel.find({}, 'title slug alternative_titles').lean();
  const norm = s => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const existingSet = new Set(existing.map(n => norm(n.title)));

  let targets = NOVELS_TO_SCRAPE;
  if (onlyArg) targets = targets.filter(t => t.title.toLowerCase().includes(onlyArg.toLowerCase()));

  let imported = 0;
  for (const entry of targets) {
    if (existingSet.has(norm(entry.title))) {
      console.log(`⏭️ Skipping "${entry.title}" — already exists in MongoDB`);
      continue;
    }

    console.log(`\n📖 Scraping [${entry.source.toUpperCase()}] "${entry.title}"...`);
    try {
      const { meta, chapterUrls } = entry.source === 'net'
        ? await scrapeFromNet(entry)
        : await scrapeFromCom(entry);

      console.log(`  Author: ${meta.author} | Year: ${meta.published_year} | Status: ${meta.publishing_status} | Genres: ${meta.genres.join(', ')}`);
      console.log(`  Chapter links found: ${chapterUrls.length}`);

      const chapters = await fetchAllChaptersComplete(entry.source, chapterUrls);
      console.log(`  Uploading cover & ${chapters.length} chapters to R2 + MongoDB...`);

      const saved = await saveNovelDirectToMongoAndR2(meta, chapters, entry.url);
      console.log(`  ✅ SAVED "${meta.title}" → /novel/${saved.slug} (${chapters.length} ch | createdAt: ${saved.createdAt.toISOString().slice(0, 10)})`);
      existingSet.add(norm(entry.title));
      imported++;
    } catch (err) {
      console.error(`  ❌ FAILED "${entry.title}":`, err.message);
    }
  }

  console.log(`\n🎉 All done! Newly imported: ${imported} novels.`);
  await mongoose.disconnect();
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
