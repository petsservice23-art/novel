/**
 * Shared chapter content cleaner for SegyeNovels.
 * Strips translator/editor/proofreader credits, TL/PR/editor/author notes,
 * Patreon/Ko-fi/BuyMeACoffee/PayPal/Trakteer/Saweria donation promos,
 * Discord invites (including homoglyph/diacritic obfuscations),
 * NovelUpdates rating requests, adblocker begging, end-of-chapter footer blocks,
 * and aggregator/pirate site watermarks while strictly preserving real story text.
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
  '\u0268': 'i', // ɨ
  '\u0197': 'I', // Ɨ
  '\u00f8': 'o', // ø
  '\u00d8': 'O', // Ø
  '\u0142': 'l', // ł
  '\u0141': 'L', // Ł
  '\u0111': 'd', // đ
  '\u0110': 'D', // Đ
  '\u00f0': 'd', // ð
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
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\u3164\uFEFF]/g, '')
    .replace(/[\u00d8\u00f0\u00f8\u0110\u0111\u0141\u0142\u0197\u0268\u0405\u0406\u0410\u0412\u0415\u041a\u041c\u041d\u041e\u0420\u0421\u0422\u0423\u0425\u0430\u0432\u0435\u043a\u043c\u043d\u043e\u0440\u0441\u0442\u0443\u0445\u0455\u0456]/g, (ch) => HOMOGLYPH_MAP[ch] || ch)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

function normalizeForMatch(raw) {
  return normalizeHomoglyphs(stripHtmlTags(String(raw || '')))
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Inline watermark/note phrases safe to remove even inside longer story paragraphs
const INLINE_WATERMARK_REGEXES = [
  /the most up[-\s]?to[-\s]?date novels are published on\s+[^\s<]+\.?/gi,
  /(?:for\s+more,?\s*(?:please\s+)?)?visit\s+[^\s<]*(?:light\s*novel|novel\s*world|novel\s*pub|novel\s*bin|freewebnovel|novelfull|readlightnovel|boxnovel|\[\.\]|_)[^\s<]*\.?/gi,
  /follow current novels on\s+[^\s<]+\.?/gi,
  /new chapters are published on\s+[^\s<]+\.?/gi,
  /this chapter (?:is |was )?(?:first )?upload(?:ed)? (?:first )?(?:at|on|by)\s+[^\s<]+\.?/gi,
  /read latest chapters?\s+(?:at|on)\s+[^\s<]+\.?/gi,
  /for more chapters,?\s*(?:please )?(?:check out|visit)\s+(?:my |our )?(?:patreon|ko-fi|site|website)[^\s<]*(?:\s+here\s*[-–—>]*\s*[^\s<]*)?\.?/gi,
  /\*{2,}\s*read at [a-z0-9_.-]+\.[a-z]{2,}[^\s*<]*\s*\*{0,}/gi,
  /\b[a-z0-9_-]*l[_.\s-]*i[_.\s-]*g[_.\s-]*h[_.\s-]*t[_.\s-]*n[_.\s-]*o[_.\s-]*v[_.\s-]*e[_.\s-]*l[_.\s-]*w[_.\s-]*o[_.\s-]*r[_.\s-]*l[_.\s-]*d(?:(?:\[\.\]|\(dot\)|[_.-])+[a-z]{2,})?[^\s<]*/gi,
  /https?:\/\/(?:www\.)?(?:discord\.gg|dsc\.gg|discord\.com\/invite|patreon\.com|ko-fi\.com|buymeacoffee\.com|buymeacoff\.ee|paypal\.me|trakteer\.id|saweria\.co|genesistls\.com|woopread\.[a-z]+|lunarletters\.[a-z]+|novelphoenix\.[a-z]+|novelworldtranslations\.blogspot\.com)[^\s<]*/gi,
  /\bpatreon(?:\(\.\)|\[\.\])com\/\S+/gi,
  /\(\s*(?:tl(?:\s*notes?)?|tl\/n|pr(?:\s*notes?|\/n)|t\/n|tln)\s*[:\-–—]\s*[^)]{1,240}\)/gi,
  /\[\s*(?:tl(?:\s*notes?)?|tl\/n|pr(?:\s*notes?|\/n)|t\/n|tln)\s*[:\-–—]\s*[^\]]{1,240}\]/gi,
  /\{\s*(?:tl(?:\s*notes?)?|tl\/n|pr(?:\s*notes?|\/n)|t\/n|tln)\s*[:\-–—]\s*[^}]{1,260}\}/gi,
];

// Explicit chapter footer boundary lines — everything from here through end of chapter (within trailing 12 paragraphs / last 35%) is non-story chatter
const FOOTER_BOUNDARY_REGEXES = [
  /^[-–—*_\s(\[]*(?:the\s+)?end\s+of\s+(?:the\s+)?chapter(?:\s+\d+)?[-–—*_\s.)\]]*$/i,
  /^<\s*chapter\s+\d+\s*>\s*fin\.?$/i,
];

// Unmistakable non-story URLs / platform promos (safe even if wrapped in brackets/parens; still <= 750 chars)
const HARD_PROMO_REGEXES = [
  /discord(?:\.+|\(\.\)|\[\.\])gg\/\S+/i,
  /dsc\.gg\/\S+/i,
  /discord\.com\/invite\/\S+/i,
  /invite\/sqwtjpptm9/i,
  /\bdiscord\s*(?:link|server)?\s*[:\-–—]+\s*(?:https?:\/\/|discord\.gg|dsc\.gg)/i,
  /\billustrations?\s*[:\-–—]?\s*(?:in|posted\s+in|on)?\s*(?:our\s+)?discord\b/i,
  /\blink\s+to\s+donations\s+in\s+(?:the\s+)?discord\b/i,
  /\bpatreon(?:\(\.\)|\[\.\]|\.)com\b/i,
  /\bko-?fi(?:\(\.\)|\[\.\]|\.)com\b/i,
  /\bko-?fi\s+(?:link|page)\b/i,
  /\bbuymeacoffee\b/i,
  /\bbuymeacoff\.ee\b/i,
  /\bbuying\s+me\s+(?:a\s+)?coffee\b/i,
  /\btrakteer\.id\b/i,
  /\bsaweria\.co\b/i,
  /\bpatreon\b.*?\b(?:chapter|support|patron|pledg|member|compulsory|visit|monthly|tier|subscribe|release|ahead|seek|becom|peeps|thank|hire|assist)\b/i,
  /\b(?:support|pledg|subscrib|thank\s+you|thanks\s+to|patron|becom|visit|advanced\s+chapters?|advance\s+chapters?|chapters?\s*(?:\(part\)\s*)?ahead|full\s+chapters\b.*|\$\d+)\b.*?\bpatreon\b/i,
  /\bbecome\s+a\s+patreon\b/i,
  /\b(?:patron|pledg|supporter|exclusive\s+member)\b.*?\b(?:patreon|ko-fi|advanced\s+chapters?|lunar\s+letters|goblinslate)\b/i,
  /\bpatreon\s+is\s+not\s+compulsory\b/i,
  /\bpatrons,?\s*please\s+visit\b/i,
  /\bbrowse\s+the\s+table\s+of\s+contents\s+or\s+become\s+a\s+patron\b/i,
  /\bbecome\s+a\s+(?:supreme\s+)?patron\b/i,
  /\bi\s+am\s+seeking\s+your\s+support\s+on\s+patreon\b/i,
  /\bplease\s+consider\s+becoming\s+a\s+patron\b/i,
  /\bko-?fi\b.*?\b(?:chapter|support|donat|subscrib|bonus|http|\.com|link|page|buy\s+me|cof+ee|\/)\b/i,
  /\b(?:support\s+us\s+on|previous\s+chapter.*|advanced\s+chapters?\s+in|illustration\b.*|thanks\s+a\s+lot\b.*for\s+the)\s+ko-?fi\b/i,
  /\bthanks\s+a\s+lot,\s*[a-z0-9_.\s-]+,\s*for\s+the\s+ko-?fi!*/i,
  /^ko-?fi(?:buy\s+me\s+a\s+cof+ee)?[!.\s]*$/i,
  /\bwordexcerpt\b/i,
  /window\.pubfuturetag\b/i,
  /window\.googletag\b/i,
  /adsbygoogle\b/i,
  /^<svg\s+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/i,
  /\bhttps?:\/\/(?:www\.)?facebook\.com\/[A-Za-z0-9_.-]+/i,
  /^it['’]?s\s+varietl,\s*i\s+only\s+wanted\s+to\s+say\b/i,
  /\blooking\s+for\s+(?:more\s+)?(?:korean|chinese|japanese)?\s*translators\b.*?\bdiscord\b/i,
  /\bclick\s+here\s+to\s+be\s+a\s+supporter\s+and\s+get\s+to\s+read\b/i,
  /\byou\s+can\s+rate\/review\s+this\s+series/i,
  /^\{\d+\}\s*[a-z0-9\s.'’-]+\s*[-–—]\s*https?:\/\/en\.wikipedia\.org\/wiki\/\S+$/i,
  /\bone-time\s+donation\s+to\s+support\s+our\s+translations\b/i,
  /\bsponsor\s+chapters?\s+are\s+now\s+open\b/i,
  /\badvanced\s+chapters\b.*?\b(?:supporting\s+me|give\s+me\s+a\s+tip|patrons?|patreon|ko-fi|coins)\b/i,
  /\bdislike\s+splitting\s+viewers\b.*?\btip\b/i,
  /\bsupport\s+this\s+novel\s+on\s+(?:nu|novel\s*updates)\b/i,
  /\b(?:rate|review|vote)\s+(?:it|this\s+(?:novel|series|novel\s+translation)|the\s+novel)\s+(?:and\s+drop\s+a\s+review\s+)?(?:on|at)\s+(?:nu|novel\s*updates)\b/i,
  /\b(?:rating\s+and\s+(?:a\s+)?review|reviewing\s+and\s+rating|rate\s+and\s+leave\s+a\s+review)\b.*?\bnovel\s*updates\b/i,
  /\bnovel\s*updates\b.*?\b(?:rate|review|vote|reading\s+list|support|thanks)\b/i,
  /\byou\s+can\s+rate\s+this\s+series\s*here\b/i,
  /\bit\s+helps\s+the\s+website\s+and\s+helps\s+people\s+find\s+this\s+novel\b/i,
  /\bthis\s+is\s+a\s+new\s+novel,\s+the\s+(?:first|second|third|fourth|fifth|\d+\w*)\s+korean\s+novel\s+here\b/i,
  /\bwanna\s+read\s+ahead\?\s*buy\s+coins\b/i,
  /\bunlock\s+chapters\s+with\s+coins\s+or\s+rather\b/i,
  /\bwanna\s+unlock\s+all\s+premium\s+chapters\b/i,
  /\bwhitelist\s+this\s+site\s+in\s+your\s+a\*?d?blocker\b/i,
  /\bg00gl-?senpai\b/i,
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
  /\[\s*\d+\s*(?:tp|coins?)\s+(?:donation!?|have\s+been\s+sponsored\.?)\s*\]/i,
  /\[\s*you\s+received\s+\d+\s*tp\s+as\s+a\s+donation\.?\s*\]/i,
  /\bthe\s+most\s+up[-\s]?to[-\s]?date\s+novels\s+are\s+published\s+on\b/i,
  /\byou\s+can\s+also\s+support\s+us\s+by\s+becoming\s+an\s+exclusive\s+member/i,
  /\bfinancially\s+support\s+the\s+team\s+and\s+keep\s+the\s+site\s+running\b/i,
  /\bsupport\s+(?:my|our)\s+translation\b/i,
  /\bsupport\s+the\s+translator\s+financially\b/i,
  /\bpurchasing\s+the\s+official\s+version\s+when\s+it['’]?s\s+available\b/i,
  /\bthe\s+translation\s+isn['’]?t\s+accurate\s+and\s+the\s+language\s+used\s+is\s+considered\s+informal\b/i,
  /\bhi,\s*thanks\s+for\s+reading\s+this\s+chapter\b/i,
  /\bif\s+you(?:'re|\s+are|\s+did)?\s*enjoy(?:ed|ing)?\s+this\s+(?:novel|story|chapter|translation)\b.*?(?:rate|review|support|patreon|ko-fi|discord|nu|novel\s*updates|share|comment)/i,
  /\bplease\s+consider\s+supporting\s+this\s+novel\b/i,
  /\byour\s+votes,\s*comments,\s*and\s+treats\s+will\s+really\s+motivate\s+me\b/i,
  /\bi\s+cannot\s+find\s+the\s+novel\s+version\s+of\s+this\s+manhwa\s+anywhere\b/i,
  /\bpicking\s+up\s+this\s+series\b.*?\btranslat/i,
  /\bcould\s+only\s+translate\s+up\s+to\s+the\s+free\s+chapters\b/i,
  /\bfrom\s+baka-tsuki\s*jump\s+to\b/i,
];

// Standalone credit & note headers/lines (evaluated ONLY when NOT opening-quoted dialogue & <= 700 chars)
const CREDIT_LINE_REGEXES = [
  /^(?:[\[\(\{\*★✦❖●•\-–—=_~]+\s*)?(?:translators?|(?:\(re\)\s*)?translated\s+by|translation\s+by|tl\s*\/\s*(?:ed|editor|pr)|tl\s*(?:&|and)\s*(?:ed|editor)|tl\s+by|ed\s+by|pr\s+by|t\/l|tl\/n|pr\/n|tl|editors?|edited(?:\s+by)?|editor\s+group|tl\s+group|proofreaders?|proofread\s+by|proofreading|typeset(?:ter|ting)?|clean(?:er|ing)|raw\s+provider|quality\s+check(?:er)?)(?:\s*\/\s*(?:editor|tl|proofreader|cleaner))?\s*(?:[:：\-–—\]\)\}]|$)/i,
  /^(?:[\[\(\{]\s*)?(?:\(re\)\s*)?(?:translators?|translated\s+by|tl\s+by|edited\s+by|ed\s+by|proofread\s+by|pr\s+by)\s+[A-Za-z0-9_.\-@&'\s]{1,60}(?:\s*[\]\)\}])?$/i,
  /^(?:[\[\(\{\*]+\s*)?(?:translator\s+and\s+editor\s+notes?|translator['’]?s?\s+(?:notes?|corner)|editor['’]?s?\s+notes?|tl\s+notes?|pr\s+notes?|t\/n|tl\/n|pr\/n|tln|tl\s+rambles?|a\/n|author['’]?s?\s+notes?|footnotes?)\s*(?:[:：\-–—\[\]\)\}]|$)/i,
  /^[\[\(\{]\s*(?:note|t\/n|tl\/n|pr\/n|pr\s+note|tl\s+note|a\/n)\s*[:\-–—]/i,
  /^(?:that['’]?s\s+all,?\s*)?(?:thank\s+you\s+for\s+reading|thanks\s+for\s+reading|happy\s+reading)(?:\s+(?:this\s+chapter|our\s+translations?|everyone|guys|all))?[!.\s~❤♥❤️🙏😊]*$/i,
  /^(?:\d+\s*\/\s*\d+\s*)?enjoy\s+the\s+chappy[!.\s]*$/i,
  /^thanks\s+and\s+enjoy[!.\s]*$/i,
  /^cheer\s+me\s+on[\s!.\p{Emoji_Presentation}\p{Extended_Pictographic}]*$/iu,
  /^(?:please\s+)?(?:support\s+us|support\s+the\s+translator|join\s+our\s+discord|subscribe\s+to\s+our\s+patreon)[!.\s]*$/i,
  /^please\s+point\s+out\s+any\s+mistakes\s+if\s+you\s+find\s+one[!.]*$/i,
  /^(?:for\s+more,?\s*)?read\s+(?:more\s+)?(?:chapters?\s+)?(?:at|on)\s+https?:\/\/\S+$/i,
  /^(?:for\s+more,?\s*)?read\s+(?:more\s+)?(?:chapters?\s+)?(?:at|on)\s+[a-z0-9_.-]+\.(?:com|net|org|gg|io|xyz|co|blogspot\S*)[!.\s*]*$/i,
  /^(?:for\s+more,?\s*)?visit\s*[.,!]*$/i,
  /^i\.com$/i,
  /^source\s*[:：]\s*\S+$/i,
  /^(?:previous|next)\s+chapter\s*$/i,
  /^\*+noticed\*+$/i,
  /^we\s+are\s+recruiting[!.]*$/i,
  /^-\s*readers\s+are\s+asked\s+to\s+enjoy\s+the\s+fan\s+translation\s+quietly\b/i,
  /^-\s*it['’]?s\s+recommended\s+to\s+add\s+this\s+to\s+your\s+reading\s+list\b/i,
  /^-\s*readers\s+are\s+encouraged\s+to\s+support\s+the\s+original\s+creators\b/i,
  /^-\s*there\s+are\s+links\s+provided\s+to\s+support\s+the\s+translator\b/i,
  /^(?:thank\s+you\s+for\s+your\s+support\s+and\s+for\s+being\s+a\s+part\s+of\s+this\s+amazing\s+community|hey,\s*web\s+novels?\s+fans\s+and\s+supporters!?)\.?$/i,
  /^we\s+hope\s+you\s+enjoyed\s+this\s+chapter\b/i,
  /^---toggle\s+new\s+ads$/i,
  /^[•★✦❖❁\s]*by\s+esraa\b.*$/i,
  /^(?:reaper\s+scans|happybear13|wuttisyun)$/i,
  /^status\s*:\s*\d+\s*\/\s*week\b/i,
  /^illustrations?\s*:\s*none\s*$/i,
  /^sns\s*:\s*when\s+referring\s+to\s+social\s+media\b/i,
  // Unquoted discord announcements / chat invites
  /(?:contact|chat with|reach|find|join|follow|check)\s+(?:me|us|our)?\s*(?:through|on|at)?\s*(?:our\s+)?discord\b/i,
  /\bjoin\s+(?:the|our|[a-z0-9'’_-]+\s+(?:novel\s+)?discussion\s+on)\s+discord\b/i,
  /\bdiscord\s+(?:channel|chat|invites?|server)\b/i,
  /\bfor\s+any\s+(?:mistakes\s+)?(?:errors|mistakes)\s+(?:and\s+issues\s+)?(?:please\s+)?(?:don['’]?t\s+hesitate\s+to\s+)?contact\s+(?:me|us)\b/i,
  /\breport\s+(?:mistakes|errors|typos)\b.*?\b(?:discord|woopread|here|at:)/i,
];

function startsWithOpeningQuote(norm) {
  return /^[""“‘'«「『]/.test(norm);
}

/**
 * Strip safe inline watermarks from a single paragraph string.
 * Leaves string untouched (no whitespace normalization) if no watermark regex matched.
 */
function cleanInlineText(text) {
  if (!text || typeof text !== 'string') return text;
  let result = text;
  let changed = false;

  for (const rx of INLINE_WATERMARK_REGEXES) {
    rx.lastIndex = 0;
    if (rx.test(result)) {
      rx.lastIndex = 0;
      result = result.replace(rx, ' ');
      changed = true;
    } else {
      const normalized = normalizeHomoglyphs(result);
      rx.lastIndex = 0;
      if (normalized !== result && rx.test(normalized)) {
        rx.lastIndex = 0;
        result = normalized.replace(rx, ' ');
        changed = true;
      }
    }
    rx.lastIndex = 0;
  }

  if (!changed) return text;

  return result
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+(<\/[a-z0-9]+>)/gi, '$1')
    .replace(/(<[a-z0-9]+[^>]*>)\s+/gi, '$1')
    .trim();
}

/**
 * Determine whether a single paragraph is non-story filler/credit/promo.
 * @param {string} rawParagraph
 * @param {{ isAdjacentToFiller?: boolean, positionRatio?: number }} [ctx]
 */
function isFillerParagraph(rawParagraph, ctx = {}) {
  const norm = normalizeForMatch(rawParagraph);
  if (!norm) return true;

  // Never delete long story prose (> 750 chars) as a whole paragraph
  if (norm.length > 750) return false;

  // Hard promo/link/site checks
  for (const rx of HARD_PROMO_REGEXES) {
    if (rx.test(norm)) return true;
  }

  // Obfuscated domain watermarks
  const collapsed = norm.replace(/[\s_.\-*\[\]()]+/g, '');
  if (
    norm.length <= 240 &&
    /(lightnovelworld|lightnovelpub|lightnovelcave|novelworldtranslations|readlightnovel|freewebnovel|novelfull|boxnovel|genesistls|lunarletters|woopread|wetriedtls|novelphoenix|goblinslate)/i.test(collapsed)
  ) {
    return true;
  }

  // Context-dependent short CTA ("Click here!", "Notes:", "Footnotes:", multi-line Discord errors prompt, top/bot short Ed:/PR:)
  const isEdge = ctx.isAdjacentToFiller || (ctx.positionRatio !== undefined && (ctx.positionRatio >= 0.78 || ctx.positionRatio <= 0.12));
  if (isEdge) {
    if (/^click\s+here[!.]*$/i.test(norm)) return true;
    if (/^(?:notes?|footnotes?)\s*:?$/i.test(norm)) return true;
    if (/^(?:ed|pr)\s*[:：]\s*[A-Za-z0-9_.\-@&\s]{1,50}$/i.test(norm) && !startsWithOpeningQuote(norm)) return true;
    if (/^for\s+any\s+(?:mistakes\s+)?errors\s+and\s+issues\s*$/i.test(norm)) return true;
    if (/^(?:please\s+)?contact\s+(?:me|us)\s+through\s*:?$/i.test(norm)) return true;
    if (/^important\s*:\s*.*(?:raws|translate|episode\s+\d+)/i.test(norm)) return true;
    if (/^note\s*:\s*.*(?:translator|translat|raws|feedback|series)/i.test(norm)) return true;
  }

  // Footer boundary lines
  for (const rx of FOOTER_BOUNDARY_REGEXES) {
    if (rx.test(norm)) return true;
  }

  // Do not run softer credit/discord-word/thanks rules on opening-quoted story dialogue
  if (startsWithOpeningQuote(norm)) {
    return false;
  }

  if (norm.length <= 650) {
    for (const rx of CREDIT_LINE_REGEXES) {
      if (rx.test(norm)) return true;
    }
  }

  return false;
}

/**
 * Compute removal flags across an ordered list of paragraph strings (plain or HTML),
 * including trailing footer truncation after explicit "--- End of the Chapter ---" boundaries
 * or unclosed multi-paragraph "[TL: ...]" blocks at the end of a chapter.
 */
function computeFillerFlags(paragraphs) {
  const inlineCleaned = paragraphs.map((p) => cleanInlineText(typeof p === 'string' ? p : ''));
  const len = inlineCleaned.length;

  const flags = inlineCleaned.map((p, idx) =>
    isFillerParagraph(p, { positionRatio: len > 1 ? idx / (len - 1) : 0 })
  );

  // Truncate everything after an explicit footer boundary near the end of the chapter
  for (let i = 0; i < len; i++) {
    const norm = normalizeForMatch(inlineCleaned[i]);
    const isNearEnd = (len - i) <= 12 && (len <= 4 || i / (len - 1) >= 0.65);
    if (isNearEnd && FOOTER_BOUNDARY_REGEXES.some((rx) => rx.test(norm))) {
      for (let j = i; j < len; j++) flags[j] = true;
      break;
    }
  }

  // Handle unclosed multi-paragraph "[TL: ..." / "[Translator..." / "[NOTE:..." footer blocks near the end
  for (let i = Math.max(0, len - 10); i < len; i++) {
    const norm = normalizeForMatch(inlineCleaned[i]);
    if (/^[\[\(\{]\s*(?:tl|tl\/n|pr\/n|t\/n|translator|editor|note|a\/n)\s*[:\-]/i.test(norm) && !/[\]\)\}]/.test(norm)) {
      for (let j = i; j < len; j++) {
        flags[j] = true;
        if (/[\]\)\}]/.test(normalizeForMatch(inlineCleaned[j]))) break;
      }
    }
  }

  // Second pass for adjacent short CTAs / split promos
  for (let i = 0; i < len; i++) {
    if (!flags[i]) {
      const adjacent = (i > 0 && flags[i - 1]) || (i < len - 1 && flags[i + 1]);
      if (adjacent) {
        flags[i] = isFillerParagraph(inlineCleaned[i], {
          isAdjacentToFiller: true,
          positionRatio: len > 1 ? i / (len - 1) : 0,
        });
      }
    }
  }

  return { inlineCleaned, flags };
}

/**
 * Clean an array of paragraph strings, returning { paragraphs, removed }.
 */
function cleanParagraphArray(paragraphs) {
  if (!Array.isArray(paragraphs)) return { paragraphs: [], removed: [] };

  const { inlineCleaned, flags } = computeFillerFlags(paragraphs);
  const kept = [];
  const removed = [];

  for (let i = 0; i < paragraphs.length; i++) {
    const original = typeof paragraphs[i] === 'string' ? paragraphs[i] : '';
    const current = inlineCleaned[i];
    if (flags[i]) {
      if (normalizeForMatch(original).length > 0) {
        removed.push(normalizeForMatch(original));
      }
    } else {
      if (current !== original) {
        removed.push(`[INLINE] ${normalizeForMatch(original)} => ${normalizeForMatch(current)}`);
      }
      if (normalizeForMatch(current).length > 0) {
        kept.push(current);
      }
    }
  }

  return { paragraphs: kept, removed };
}

/**
 * Clean chapter content regardless of storage format:
 * - Array<string> (JSON paragraph array, as used on R2)
 * - HTML string containing <p>...</p> blocks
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
        if (between) blocks.push(between);
      }
      blocks.push(match[0]);
      lastIndex = pRegex.lastIndex;
    }
    if (lastIndex < trimmed.length) {
      const tail = trimmed.slice(lastIndex).trim();
      if (tail) blocks.push(tail);
    }

    if (blocks.length > 0) {
      const { inlineCleaned, flags } = computeFillerFlags(blocks);
      const removed = [];
      const keptBlocks = [];

      for (let i = 0; i < blocks.length; i++) {
        const raw = blocks[i];
        const current = inlineCleaned[i];
        if (flags[i]) {
          if (normalizeForMatch(raw).length > 0) {
            removed.push(normalizeForMatch(raw));
          }
        } else {
          if (current !== raw) {
            removed.push(`[INLINE] ${normalizeForMatch(raw)} => ${normalizeForMatch(current)}`);
          }
          if (normalizeForMatch(current).length > 0) {
            keptBlocks.push(current);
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
  HAS_REAL_HTML_REGEX,
};
