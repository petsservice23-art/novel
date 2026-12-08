/**
 * Shared chapter content cleaner for SegyeNovels.
 * Strips translator/editor credits, translator/author notes headers,
 * Patreon/Ko-fi/BuyMeACoffee/PayPal donation promos, Discord invites,
 * NovelUpdates review begging, and aggregator/pirate site watermarks,
 * while strictly preserving real story narration and dialogue.
 */

const HOMOGLYPH_MAP = {
  '\u0430': 'a', // а
  '\u0410': 'A', // А
  '\u0435': 'e', // е
  '\u0415': 'E', // Е
  '\u043e': 'o', // о
  '\u041e': 'O', // О
  '\u0440': 'p', // р
  '\u0420': 'P', // Р
  '\u0441': 'c', // с
  '\u0421': 'C', // С
  '\u0445': 'x', // х
  '\u0425': 'X', // Х
  '\u0456': 'i', // і
  '\u0406': 'I', // І
  '\u0443': 'y', // у
  '\u0423': 'Y', // У
  '\u043a': 'k', // к
  '\u041a': 'K', // К
  '\u0442': 't', // т
  '\u0422': 'T', // Т
  '\u043d': 'h', // н
  '\u041d': 'H', // Н
  '\u0432': 'b', // в
  '\u0412': 'B', // В
  '\u043c': 'm', // м
  '\u041c': 'M', // М
  '\u0455': 's', // ѕ
  '\u0405': 'S', // Ѕ
};

const REAL_HTML_TAG_REGEX = /<\/?(?:p|div|span|br|strong|em|b|i|u|s|a|h[1-6]|ul|ol|li|blockquote|pre|code|hr|img|table|tr|td|th|thead|tbody|section|article|header|footer|small|sub|sup|font|center|del|ins)\b[^>]*>/gi;
const HAS_REAL_HTML_REGEX = new RegExp(REAL_HTML_TAG_REGEX.source, 'i');

function stripHtmlTags(str) {
  return str
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(REAL_HTML_TAG_REGEX, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;|&#8217;/gi, "'")
    .replace(/&#8220;|&#8221;/gi, '"');
}

function normalizeHomoglyphs(str) {
  return String(str || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/[\u0405\u0406\u0410\u0412\u0415\u041a\u041c\u041d\u041e\u0420\u0421\u0422\u0423\u0425\u0430\u0432\u0435\u043a\u043c\u043d\u043e\u0440\u0441\u0442\u0443\u0445\u0455\u0456]/g, (ch) => HOMOGLYPH_MAP[ch] || ch);
}

function normalizeForMatch(raw) {
  return normalizeHomoglyphs(stripHtmlTags(String(raw || '')))
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Inline watermark phrases safe to remove even inside longer story paragraphs
const INLINE_WATERMARK_REGEXES = [
  /the most up[-\s]?to[-\s]?date novels are published on\s+[^\s<]+\.?/gi,
  /for\s+more,?\s*(?:please\s+)?visit\s+[^\s<]*(?:light\s*novel|novel\s*world|novel\s*pub|novel\s*bin|freewebnovel|novelfull|readlightnovel|boxnovel|\[\.\]|_)[^\s<]*\.?/gi,
  /follow current novels on\s+[^\s<]+\.?/gi,
  /new chapters are published on\s+[^\s<]+\.?/gi,
  /this chapter (?:is |was )?(?:first )?upload(?:ed)? (?:first )?(?:at|on|by)\s+[^\s<]+\.?/gi,
  /read latest chapters?\s+(?:at|on)\s+[^\s<]+\.?/gi,
  /for more chapters,?\s*(?:please )?(?:check out|visit)\s+(?:my |our )?(?:patreon|ko-fi|site|website)[^\s<]*(?:\s+here\s*[-–—>]*\s*[^\s<]*)?\.?/gi,
  /\*{2,}\s*read at [a-z0-9_.-]+\.[a-z]{2,}[^\s*<]*\s*\*{0,}/gi,
  /\b[a-z0-9_-]*l[_.\s-]*i[_.\s-]*g[_.\s-]*h[_.\s-]*t[_.\s-]*n[_.\s-]*o[_.\s-]*v[_.\s-]*e[_.\s-]*l[_.\s-]*w[_.\s-]*o[_.\s-]*r[_.\s-]*l[_.\s-]*d(?:(?:\[\.\]|\(dot\)|[_.-])+[a-z]{2,})?[^\s<]*/gi,
  /https?:\/\/(?:www\.)?(?:discord\.gg|dsc\.gg|discord\.com\/invite|patreon\.com|ko-fi\.com|buymeacoffee\.com|buymeacoff\.ee|paypal\.me|genesistls\.com|woopread\.[a-z]+|lunarletters\.[a-z]+|novelphoenix\.[a-z]+|novelworldtranslations\.blogspot\.com)[^\s<]*/gi,
];

// Hard promo / invite markers (safe even if wrapped in brackets or quotes)
const HARD_PROMO_REGEXES = [
  /discord\.gg\/\S+/i,
  /dsc\.gg\/\S+/i,
  /discord\.com\/invite\/\S+/i,
  /invite\/sqwtjpptm9/i,
  /(?:contact|chat with|reach|find|join|follow)\s+(?:me|us)\s+(?:through|on|at)\s+discord/i,
  /\bjoin\s+(?:the|our)\s+discord\b/i,
  /\bdiscord\s*(?:link|server)?\s*[:\-–—]+\s*(?:https?:\/\/|discord\.gg|dsc\.gg)/i,
  /\billustrations?\s*[:\-–—]?\s*(?:posted\s+in|on\s+(?:our\s+)?)\s*discord\b/i,
  /\bfor\s+any\s+(?:errors|mistakes)\s+(?:and\s+issues\s+)?(?:please\s+)?(?:don['’]?t\s+hesitate\s+to\s+)?contact\s+(?:me|us)\b/i,
  /\breport\s+(?:mistakes|errors|typos)\b.*?\b(?:discord|woopread|here|at:)/i,
  /\blink\s+to\s+donations\s+in\s+(?:the\s+)?discord\b/i,
  /\bpatreon\.com\b/i,
  /\bko-fi\.com\b/i,
  /\bbuymeacoffee\b/i,
  /\bbuymeacoff\.ee\b/i,
  /\bbuying\s+me\s+(?:a\s+)?coffee\b/i,
  /\bpatreon\b.*?\b(?:chapter|support|patron|pledg|member|compulsory|visit|monthly|tier|subscribe|release|ahead|seek|becom)\b/i,
  /\b(?:patron|pledg|supporter|exclusive\s+member)\b.*?\b(?:patreon|ko-fi|advanced\s+chapters?|lunar\s+letters|goblinslate)\b/i,
  /\bpatreon\s+is\s+not\s+compulsory\b/i,
  /\bpatrons,?\s*please\s+visit\b/i,
  /\bbrowse\s+the\s+table\s+of\s+contents\s+or\s+become\s+a\s+patron\b/i,
  /\bbecome\s+a\s+supreme\s+patron\b/i,
  /\bbecome\s+a\s+patron\b/i,
  /\bi\s+am\s+seeking\s+your\s+support\s+on\s+patreon\b/i,
  /\bplease\s+consider\s+becoming\s+a\s+patron\b/i,
  /\bko-?fi\b.*?\b(?:chapter|support|donat|subscrib|bonus|http|\.com|\/)\b/i,
  /\bone-time\s+donation\s+to\s+support\s+our\s+translations\b/i,
  /\bsponsor\s+chapters?\s+are\s+now\s+open\b/i,
  /\bsupport\s+this\s+novel\s+on\s+(?:nu|novelupdates)\b/i,
  /\b(?:rate|review)\s+(?:it|this\s+novel)\s+(?:on|at)\s+(?:nu|novelupdates)\b/i,
  /\b(?:rating\s+and\s+(?:a\s+)?review|reviewing\s+and\s+rating)\s+(?:on|at)\s+novelupdates\b/i,
  /\bnovelupdates\b.*?\b(?:rate|review|reading\s+list|support|thanks)\b/i,
  /\blunar\s+letters\b/i,
  /\bgenesistls\b/i,
  /\bwoopread\b/i,
  /\bgoblinslate\b/i,
  /\bnovelphoenix\b/i,
  /\bnovelworldtranslations\b/i,
  /\bwetried(?:tls)?\b/i,
  /\breaperscans?\b/i,
  /\basurascans?\b/i,
  /\bfenrirtranslations?\b/i,
  /\bdivinedaolibrary\b/i,
  /\bchrysanthemumgarden\b/i,
  /\bsecondlifetranslations\b/i,
  /\bhostednovel\b/i,
  /\bfoxaholic\b/i,
  /\bsleepytranslations\b/i,
  /\badvanced\s+chapters?\s+available\s+(?:on|at)\b/i,
  /\bdo\s+you\s+want\s+to\s+support\s+and\s+enjoy\s+advanced\s+chapters\b/i,
  /\bwe\s+are\s+looking\s+for\s+more\s+(?:korean|chinese|japanese)?\s*translators\b/i,
  /\[\s*\d+\s*tp\s+donation!?\s*\]/i,
  /\bthe\s+most\s+up[-\s]?to[-\s]?date\s+novels\s+are\s+published\s+on\b/i,
  /\byou\s+can\s+also\s+support\s+us\s+by\s+becoming\s+an\s+exclusive\s+member\b/i,
  /\bfinancially\s+support\s+the\s+team\s+and\s+keep\s+the\s+site\s+running\b/i,
  /\bsupport\s+(?:my|our)\s+translation\b/i,
  /\bhi,\s*thanks\s+for\s+reading\s+this\s+chapter\b/i,
  /\bif\s+you(?:'re|\s+are|\s+did)?\s*enjoy(?:ed|ing)?\s+this\s+(?:novel|story|chapter|translation)\b.*?(?:rate|review|support|patreon|ko-fi|discord|nu|novelupdates|share|comment)/i,
  /\bplease\s+consider\s+supporting\s+this\s+novel\b/i,
];

// Standalone credit & note headers/lines (evaluated when NOT opening-quoted dialogue & <= 320 chars)
const CREDIT_LINE_REGEXES = [
  /^(?:[\[\(\*★✦❖●•\-–—=_~]+\s*)?(?:translators?|translated\s+by|translation\s+by|tl\s*\/\s*(?:ed|editor|pr)|tl\s*(?:&|and)\s*(?:ed|editor)|tl\s+by|tl\s*[:：]|t\/l\s*[:：]|editors?|edited\s+by|editor\s+group|tl\s+group|proofreaders?|proofread\s+by|proofreading|typeset(?:ter|ting)|clean(?:er|ing)|raw\s+provider|quality\s+check(?:er)?)(?:\s*\/\s*(?:editor|tl|proofreader|cleaner))?\s*(?:[:：\-–—\]\)]|$)/i,
  /^(?:[\[\(]\s*)?(?:translators?|translated\s+by|edited\s+by)\s+[A-Za-z0-9_.\-@&\s]{1,50}(?:\s*[\]\)])?$/i,
  /^(?:[\[\(]\s*)?(?:translator\s+and\s+editor\s+notes?|translator['’]?s?\s+notes?|editor['’]?s?\s+notes?|tl\s+notes?|t\/n|tln|tl\s+rambles?|a\/n|author['’]?s?\s+notes?)\s*(?:[:：\-–—\]\)]|$)/i,
  /^(?:thank\s+you\s+for\s+reading|thanks\s+for\s+reading)(?:\s+(?:this\s+chapter|our\s+translations?|everyone|guys))?[!.\s~😊♥❤️🙏]*$/i,
  /^(?:please\s+)?(?:support\s+us|support\s+the\s+translator|join\s+our\s+discord|subscribe\s+to\s+our\s+patreon)[!.\s]*$/i,
  /^read\s+(?:more\s+)?(?:chapters?\s+)?(?:at|on)\s+https?:\/\/\S+$/i,
  /^read\s+(?:more\s+)?(?:chapters?\s+)?(?:at|on)\s+[a-z0-9_.-]+\.(?:com|net|org|gg|io|xyz|co|blogspot\S*)[!.\s*]*$/i,
  /^source\s*[:：]\s*\S+$/i,
  /^(?:previous|next)\s+chapter\s*$/i,
];

function startsWithOpeningQuote(norm) {
  return /^[""“‘'«「『]/.test(norm);
}

/**
 * Strip safe inline watermarks from a single plain-text paragraph.
 */
function cleanInlineText(text) {
  if (!text || typeof text !== 'string') return text;
  let result = text;
  const normCheck = normalizeHomoglyphs(result);
  // Run inline replacements against homoglyph-normalized copy ONLY if matched on raw or normalized
  for (const rx of INLINE_WATERMARK_REGEXES) {
    result = result.replace(rx, ' ');
    if (normCheck !== result) {
      // Also test if homoglyph obfuscation hid a watermark inside result
      const normalized = normalizeHomoglyphs(result);
      if (rx.test(normalized)) {
        result = normalized.replace(rx, ' ');
      }
      rx.lastIndex = 0;
    }
  }
  return result.replace(/[ \t]{2,}/g, ' ').trim();
}

/**
 * Determine whether a single paragraph is non-story filler/credit/promo.
 * @param {string} rawParagraph
 * @param {{ isAdjacentToFiller?: boolean, positionRatio?: number }} [ctx]
 */
function isFillerParagraph(rawParagraph, ctx = {}) {
  const norm = normalizeForMatch(rawParagraph);
  if (!norm) return true;

  // Never delete long story prose (> 550 chars) as a whole paragraph
  if (norm.length > 550) return false;

  // Hard promo/link/site checks (works anywhere except extremely long story paragraphs)
  for (const rx of HARD_PROMO_REGEXES) {
    if (rx.test(norm)) return true;
  }

  // Obfuscated lightnovelworld or similar spaced domain patterns (e.g. "l _ i g h t n o v e l w o r l d")
  const collapsed = norm.replace(/[\s_.\-*]+/g, '');
  if (
    norm.length <= 240 &&
    /(lightnovelworld|lightnovelpub|lightnovelcave|novelworldtranslations|readlightnovel|freewebnovel|novelfull|boxnovel|genesistls|lunarletters|woopread|wetriedtls|novelphoenix|goblinslate)/i.test(collapsed)
  ) {
    return true;
  }

  // Context-dependent short CTA ("Click here!" next to Ko-fi/Patreon/Discord promo or at very end)
  if (
    /^click\s+here[!.]*$/i.test(norm) &&
    (ctx.isAdjacentToFiller || (ctx.positionRatio !== undefined && ctx.positionRatio >= 0.8))
  ) {
    return true;
  }

  // Do not run softer credit/thanks rules on opening-quoted story dialogue
  if (startsWithOpeningQuote(norm)) {
    return false;
  }

  if (norm.length <= 320) {
    for (const rx of CREDIT_LINE_REGEXES) {
      if (rx.test(norm)) return true;
    }
  }

  return false;
}

/**
 * Clean an array of paragraph strings, returning { paragraphs, removed }.
 */
function cleanParagraphArray(paragraphs) {
  if (!Array.isArray(paragraphs)) return { paragraphs: [], removed: [] };

  // First pass: inline cleaning and normalization
  const inlineCleaned = paragraphs.map((p) => {
    if (typeof p !== 'string') return '';
    // Keep HTML tags intact if element is HTML, otherwise clean inline
    if (HAS_REAL_HTML_REGEX.test(p)) {
      const stripped = normalizeForMatch(p);
      if (INLINE_WATERMARK_REGEXES.some((rx) => { rx.lastIndex = 0; return rx.test(stripped); })) {
        // Strip inline from text content only if needed; if whole element is watermark it'll drop in pass 2
        return cleanInlineText(p);
      }
      return p.trim();
    }
    return cleanInlineText(p);
  });

  // Two-pass contextual detection (e.g. "Click here!" right after a Ko-fi promo)
  const flags = inlineCleaned.map((p, idx) =>
    isFillerParagraph(p, { positionRatio: inlineCleaned.length > 1 ? idx / (inlineCleaned.length - 1) : 0 })
  );

  // Second pass for adjacent short CTAs like "Click here!"
  for (let i = 0; i < inlineCleaned.length; i++) {
    if (!flags[i]) {
      const adjacent = (i > 0 && flags[i - 1]) || (i < inlineCleaned.length - 1 && flags[i + 1]);
      if (adjacent) {
        flags[i] = isFillerParagraph(inlineCleaned[i], {
          isAdjacentToFiller: true,
          positionRatio: inlineCleaned.length > 1 ? i / (inlineCleaned.length - 1) : 0,
        });
      }
    }
  }

  const kept = [];
  const removed = [];
  for (let i = 0; i < inlineCleaned.length; i++) {
    const original = paragraphs[i];
    const current = inlineCleaned[i];
    if (flags[i]) {
      if (original && String(original).trim().length > 0) {
        removed.push(String(original).trim());
      }
    } else {
      if (current !== (typeof original === 'string' ? original.trim() : '')) {
        removed.push(`[INLINE] ${String(original).trim()} => ${current}`);
      }
      kept.push(current);
    }
  }

  return { paragraphs: kept, removed };
}

/**
 * Clean chapter content regardless of storage format:
 * - Array<string> (JSON paragraph array, as used on R2)
 * - HTML string containing <p>...</p> or <div>...</div>
 * - Plain newline-separated text string
 *
 * Returns { content, changed, removed, abortedEmpty }.
 */
function cleanChapterContent(content) {
  if (content === null || content === undefined) {
    return { content, changed: false, removed: [], abortedEmpty: false };
  }

  // Case 1: Array of paragraphs
  if (Array.isArray(content)) {
    const { paragraphs, removed } = cleanParagraphArray(content);
    if (paragraphs.length === 0 && content.some((p) => normalizeForMatch(p).length > 0)) {
      return { content, changed: false, removed: [], abortedEmpty: true };
    }
    const changed = removed.length > 0;
    return { content: changed ? paragraphs : content, changed, removed, abortedEmpty: false };
  }

  if (typeof content !== 'string') {
    return { content, changed: false, removed: [], abortedEmpty: false };
  }

  const trimmed = content.trim();
  if (!trimmed) {
    return { content, changed: false, removed: [], abortedEmpty: false };
  }

  // Case 2: HTML string with <p> blocks
  if (/<p[\s>]/i.test(trimmed)) {
    const blocks = [];
    let lastIndex = 0;
    const pRegex = /<p\b[^>]*>[\s\S]*?<\/p>/gi;
    let match;
    while ((match = pRegex.exec(trimmed)) !== null) {
      if (match.index > lastIndex) {
        const between = trimmed.slice(lastIndex, match.index).trim();
        if (between) blocks.push({ raw: between, isTagP: false });
      }
      blocks.push({ raw: match[0], isTagP: true });
      lastIndex = pRegex.lastIndex;
    }
    if (lastIndex < trimmed.length) {
      const tail = trimmed.slice(lastIndex).trim();
      if (tail) blocks.push({ raw: tail, isTagP: false });
    }

    if (blocks.length > 0) {
      const plainTexts = blocks.map((b) => b.raw);
      const flags = plainTexts.map((p, idx) =>
        isFillerParagraph(p, { positionRatio: plainTexts.length > 1 ? idx / (plainTexts.length - 1) : 0 })
      );
      for (let i = 0; i < plainTexts.length; i++) {
        if (!flags[i] && ((i > 0 && flags[i - 1]) || (i < plainTexts.length - 1 && flags[i + 1]))) {
          flags[i] = isFillerParagraph(plainTexts[i], {
            isAdjacentToFiller: true,
            positionRatio: plainTexts.length > 1 ? i / (plainTexts.length - 1) : 0,
          });
        }
      }
      const removed = [];
      const keptBlocks = [];
      for (let i = 0; i < blocks.length; i++) {
        const raw = blocks[i].raw;
        if (flags[i]) {
          if (normalizeForMatch(raw).length > 0) removed.push(normalizeForMatch(raw));
        } else {
          const inlined = cleanInlineText(raw);
          if (inlined !== raw.trim()) {
            removed.push(`[INLINE] ${normalizeForMatch(raw)} => ${normalizeForMatch(inlined)}`);
          }
          if (normalizeForMatch(inlined).length > 0) {
            keptBlocks.push(inlined);
          }
        }
      }

      if (keptBlocks.length === 0) {
        return { content, changed: false, removed: [], abortedEmpty: true };
      }
      const changed = removed.length > 0;
      const rebuilt = keptBlocks.join('\n');
      return { content: changed ? rebuilt : content, changed, removed, abortedEmpty: false };
    }
  }

  // Case 3: Plain text (or simple <br> text) split by newlines
  const normalizedNewlines = trimmed.replace(/<br\s*\/?>/gi, '\n');
  const lines = normalizedNewlines.split(/\r?\n+/);
  const { paragraphs, removed } = cleanParagraphArray(lines);

  if (paragraphs.length === 0) {
    return { content, changed: false, removed: [], abortedEmpty: true };
  }

  const changed = removed.length > 0;
  const rebuilt = paragraphs.join('\n\n');
  return { content: changed ? rebuilt : content, changed, removed, abortedEmpty: false };
}

module.exports = {
  normalizeHomoglyphs,
  normalizeForMatch,
  cleanInlineText,
  isFillerParagraph,
  cleanParagraphArray,
  cleanChapterContent,
};
