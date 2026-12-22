// Deterministic structural cleanup rules applied across the full 58,226-entry dictionary.
// Every modification made here is deterministic and tracked separately as `rule_cleaned`
// in audit exports (distinct from manual editorial curation).

const EXPLICIT_DOUBLE_IPA = {
  abuse: 'əˈbjuːs; əˈbjuːz',
  bath: 'bæθ; bɑːθ',
  bow: 'bəʊ; baʊ',
  brass: 'bræs; brɑːs',
  live: 'lɪv; laɪv',
  suburbanization: 'səˌbɜːbənaɪˈzeɪʃən'
};

// Unify ECDICT's legacy notation with the modern British IPA used by the learner
// overrides: NURSE ɜː (not əː), NORTH/FORCE ɔː (not ɒː), closing diphthongs eɪ/aɪ/aʊ/əʊ/ɔɪ,
// KIT ɪ / FOOT ʊ for short vowels, and w for "wh". Curated modern values are unchanged.
export function modernizeIpa(ipa) {
  const text = String(ipa ?? '');
  // Leave non-IPA placeholder strings (e.g. test sentinels) untouched. Real ECDICT IPAs
  // contain IPA symbols, stress/length marks, legacy diphthongs or "hw".
  if (!/[ː:əɜɒɔɪʊɛʌæɑɡŋʃʒθðˈˌәєε^]|[aeiou]{2}|hw/i.test(text)) return text;
  return text
    .replace(/əː/g, 'ɜː')
    .replace(/ɒː/g, 'ɔː')
    .replace(/ɒi/g, 'ɔɪ')
    .replace(/ɔi/g, 'ɔɪ')
    .replace(/ɔu/g, 'əʊ')
    .replace(/əu/g, 'əʊ')
    .replace(/ou/g, 'əʊ')
    .replace(/ei/g, 'eɪ')
    .replace(/ai/g, 'aɪ')
    .replace(/au/g, 'aʊ')
    .replace(/hw/g, 'w')
    .replace(/i(?![ːaeiouəɪ])/g, (match, offset, str) => {
      const next = str[offset + 1];
      return next === undefined || /[;,\/\s()\-]/.test(next) ? 'i' : 'ɪ';
    })
    .replace(/u(?![ːaeiouəʊ])/g, (match, offset, str) => {
      const next = str[offset + 1];
      return next === undefined || /[;,\/\s()\-]/.test(next) ? 'u' : 'ʊ';
    });
}

function cleanSinglePhonetic(word, ipa, { modernize = true } = {}) {
  if (!ipa) return '';
  if (Object.hasOwn(EXPLICIT_DOUBLE_IPA, word)) {
    return EXPLICIT_DOUBLE_IPA[word];
  }
  let next = ipa.replace(/\s{2,}/g, ' ').trim();
  // Remove redundant duplicate variants like "ˈkestlə, ˈkestlə"
  const commaParts = next.split(/,\s*/);
  if (commaParts.length === 2 && commaParts[0] === commaParts[1]) {
    next = commaParts[0];
  }
  // Remove ECDICT syllable separator dots inside IPA (e.g. "in.vaiərənˈmentəl" -> "ɪnvaɪərənˈmentəl")
  if (/\./.test(next)) {
    // If dot sits between two stressed variants (e.g. "aˈb.cˈd"), replace with "; ", otherwise strip syllable dot
    next = next.replace(/\.+(?=\s*(?:[a-zæɑɒɔəɛɪʊʌɜˈˌ]|$))/gi, '');
    // Normalize legacy 'u' / 'i' / ':' if revealed cleanly
    next = next.replace(/\s*\.\s*/g, '; ').replace(/;\s*$/, '');
  }
  return modernize ? modernizeIpa(next).trim() : next.trim();
}

function cleanMeaningText(meaning) {
  let text = meaning.trim();
  // Clean obsolete DOS internal/external command noise while preserving real computing glosses before it
  text = text.replace(/;\s*DOS[内外]部命令[:：][\s\S]*$/u, '').trim();
  text = text.replace(/\[计\]\s*DOS[内外]部命令[:：][\s\S]*$/u, '').trim();
  text = text.replace(/\(COMMAND\.COM\)/g, '').trim();
  // Normalize angle brackets from ECDICT (e.g. <美>, <英>, <<圣经>>)
  text = text
    .replace(/<<([^<>]+)(?:>>|$)/g, '《$1》')
    .replace(/<([^<>]{1,12})>/g, '（$1）')
    .replace(/\\r|\\n/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return text;
}

export function cleanDomainGloss(sense) {
  const pos = Array.isArray(sense) ? sense[0] : '';
  const raw = Array.isArray(sense) ? sense[1] : String(sense);
  const m = cleanMeaningText(raw);
  if (!m || /^\[[^\]]+\]\s*$/.test(m)) return null;
  return pos ? [pos, m] : m;
}

function comparableCore(meaning) {
  return meaning
    .replace(/^\[[^\]]+\]\s*/u, '')
    .replace(/[（(][^（）()]*[）)]/gu, '')
    .replace(/[\s\p{P}]+/gu, '')
    .toLowerCase();
}

function isDomainSense(s) {
  const m = typeof s === 'string' ? s : s[1];
  return /^\[[^\]]+\]/.test(m.trim());
}

// F5a: ECDICT English definitions occasionally keep a dangling `;`/`:` or lose the
// opening quote of an example fragment. Clean deterministically before truncating to
// the two displayed senses so a dropped fragment is replaced by the next valid sense.
export function cleanEnglishSenseText(raw) {
  let text = String(raw ?? '').replace(/\\r|\\n/g, ' ').trim();
  const hadTrailingSeparator = /[,;:：；]\s*$/u.test(text);
  text = text.replace(/[\s,;:：；]+$/u, '').trim();
  if (((text.match(/"/g) ?? []).length % 2) === 1) {
    text = text.replace(/"/g, '').replace(/\s{2,}/g, ' ').trim();
    text = text.replace(/[\s,;:：；]+$/u, '').trim();
  }
  if (!text) return '';
  // "a dispassionate;" is a leftover article+adjective fragment from an upstream split
  // (harder/hardest); legitimate terse glosses such as "a resource" have no separator.
  if (hadTrailingSeparator && /^(?:a|an)\s+[\w'-]+$/i.test(text)) return '';
  return text;
}

// Legitimate article-led definitions that start with "a"/"A" + lowercase word and have
// no part of speech by design (contractions, initialisms, abbreviations).
export const POSLESS_ARTICLE_START_ALLOWLIST = new Set([
  "ain't", 'buzzsaw', "can't", "I'd", "I'm", 'litho', 'OE', "won't"
]);

export function poslessArticleStartIssue(word, pos, meaning) {
  if (String(pos ?? '').trim()) return false;
  const text = String(meaning ?? '').trim();
  if (!/^a\s+[a-z]/.test(text)) return false;
  return !POSLESS_ARTICLE_START_ALLOWLIST.has(String(word ?? ''));
}

const VALID_EN_SENSE_POS = /^(?:n|v|vt|vi|adj|adv|prep|conj|pron|int|interj|aux|num|art|abbr)\.$/;

export function englishSenseFormatIssues(meaning, { word = '', pos = '' } = {}) {
  const issues = [];
  const text = String(meaning ?? '').trim();
  const trimmedPos = String(pos ?? '').trim();
  if (/[,;:：；]$/u.test(text)) issues.push('trailing_punctuation');
  if (((text.match(/"/g) ?? []).length % 2) === 1) issues.push('unbalanced_quote');
  if ((text.match(/\(/g) ?? []).length !== (text.match(/\)/g) ?? []).length) issues.push('unbalanced_parens');
  if (trimmedPos && !VALID_EN_SENSE_POS.test(trimmedPos)) issues.push('invalid_pos');
  if (word && poslessArticleStartIssue(word, trimmedPos, text)) issues.push('posless_article_start');
  return issues;
}

// Split on separators outside brackets so explanatory parentheses stay intact.
function splitTopLevelMeaning(text, separators) {
  const parts = [];
  let depth = 0;
  let buffer = '';
  for (const ch of text) {
    if ('（(【['.includes(ch)) depth++;
    else if ('）)】]'.includes(ch)) depth = Math.max(0, depth - 1);
    if (depth === 0 && separators.includes(ch)) {
      if (buffer.trim()) parts.push(buffer.trim());
      buffer = '';
    } else {
      buffer += ch;
    }
  }
  if (buffer.trim()) parts.push(buffer.trim());
  return parts;
}

function mergeSamePosMeanings(list) {
  const terms = [];
  const seen = new Set();
  for (const meaning of list) {
    for (const group of splitTopLevelMeaning(meaning, ['；', ';'])) {
      for (const term of splitTopLevelMeaning(group, ['，', ','])) {
        const key = term.replace(/\s+/g, '').toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        terms.push(term);
      }
    }
  }
  return terms.join('，');
}

// F5a: merge duplicate ordinary rows that share the same part of speech into one row.
function mergeDuplicatePosRows(senses) {
  const firstIndexByPos = new Map();
  const merged = [];
  const meaningsByPos = new Map();
  for (const s of senses) {
    const isArray = Array.isArray(s);
    const pos = isArray ? s[0] : '';
    const meaning = isArray ? s[1] : String(s);
    const isDomain = /^\[[^\]]+\]/.test(meaning.trim());
    if (!pos || isDomain) {
      merged.push({ sense: s, pos: null });
      continue;
    }
    if (!meaningsByPos.has(pos)) {
      meaningsByPos.set(pos, []);
      firstIndexByPos.set(pos, merged.length);
      merged.push({ sense: s, pos });
    } else {
      // Remove the duplicate placeholder if it was already pushed; we only push once.
    }
    meaningsByPos.get(pos).push(meaning);
  }
  return merged.map(({ sense, pos }) => {
    if (!pos) return sense;
    const list = meaningsByPos.get(pos) ?? [];
    if (list.length <= 1) return sense;
    const mergedMeaning = mergeSamePosMeanings(list);
    return [pos, mergedMeaning];
  });
}

// F5a: participial adjectives used in collocations were sometimes tagged `v.` in the
// extension data (e.g. "overwhelming majority", "highly organized desk"). Keep genuine
// base-form verbs while re-tagging attributive/predicative participle phrases.
const BASE_VERBS_ENDING_LIKE_PARTICIPLES = new Set([
  'spring', 'bring', 'sing', 'ring', 'sting', 'swing', 'cling', 'fling', 'sling', 'wring',
  'string', 'ping', 'ting', 'zing', 'breed', 'feed', 'need', 'seed', 'weed', 'bleed',
  'speed', 'proceed', 'succeed', 'exceed', 'precede', 'concede', 'accede', 'recede',
  'embed', 'shed', 'shred', 'wed', 'red'
]);
const NON_ADVERB_LY = new Set([
  'apply', 'comply', 'imply', 'reply', 'supply', 'rely', 'multiply', 'fly', 'ally',
  'bully', 'jelly', 'rally', 'tally', 'belly', 'only', 'early', 'likely', 'friendly',
  'lovely', 'silly', 'daily', 'weekly', 'monthly', 'yearly', 'costly', 'deadly',
  'elderly', 'lonely', 'orderly', 'kindly', 'timely', 'lively', 'chilly', 'curly'
]);

function looksLikeParticiple(token) {
  const core = token.replace(/^['-]+|['-]+$/g, '');
  if (BASE_VERBS_ENDING_LIKE_PARTICIPLES.has(core)) return false;
  return /(?:ing|ed)$/.test(core);
}

function looksLikeAdverb(token) {
  return /ly$/.test(token) && !NON_ADVERB_LY.has(token);
}

export function normalizeCollocationPos(collocation) {
  const pos = collocation?.pos;
  if (pos !== 'v.') return pos;
  const phrase = String(collocation.phrase ?? '').trim().toLowerCase();
  const tokens = phrase.replace(/^(?:a|an|the)\s+/u, '').split(/\s+/).filter(Boolean);
  if (!tokens.length) return pos;
  const first = tokens[0];
  if (first === 'be') {
    if (tokens[1] && looksLikeAdverb(tokens[1]) && tokens[2] && looksLikeParticiple(tokens[2])) {
      return 'adj.';
    }
    return pos;
  }
  if (looksLikeParticiple(first)) return 'adj.';
  if (looksLikeAdverb(first) && tokens[1] && looksLikeParticiple(tokens[1])) return 'adj.';
  return pos;
}

export function normalizeCollocation(collocation) {
  if (!collocation || typeof collocation !== 'object') return collocation;
  const pos = normalizeCollocationPos(collocation);
  return pos === collocation.pos ? collocation : { ...collocation, pos };
}

export function collocationPosIssue(collocation) {
  return collocation?.pos === 'v.' && normalizeCollocationPos(collocation) !== 'v.';
}

/**
 * Clean a single packed entry tuple `[ipa, senses, tags, flags, extraForms?, enSenses?]` in-place.
 * Returns `{ ipaChanged, sensesChanged }` so audit can distinguish untouched vs rule-cleaned entries.
 */
export function cleanEntryStructurally(word, packed, { skipSenses = false, skipIpaModernization = false } = {}) {
  let ipaChanged = false;
  let sensesChanged = false;

  const cleanedIpa = cleanSinglePhonetic(word, packed[0], { modernize: !skipIpaModernization });
  if (cleanedIpa !== packed[0]) {
    packed[0] = cleanedIpa;
    ipaChanged = true;
  }

  // F5a: clean English definition fragments across the whole dictionary (and keep at
  // most two senses, replacing any dropped fragment by nothing since enSenses are already
  // built from the splitter; curated overrides are applied before this step).
  if (Array.isArray(packed[5])) {
    const cleanedEn = [];
    for (const s of packed[5]) {
      const pos = Array.isArray(s) ? s[0] : '';
      const raw = Array.isArray(s) ? s[1] : String(s);
      const meaning = cleanEnglishSenseText(raw);
      if (!meaning) continue;
      cleanedEn.push(pos ? [pos, meaning] : meaning);
    }
    if (JSON.stringify(cleanedEn) !== JSON.stringify(packed[5])) {
      packed[5] = cleanedEn;
      sensesChanged = true;
    }
  }

  if (skipSenses || !Array.isArray(packed[1])) {
    return { ipaChanged, sensesChanged };
  }

  const rawSenses = packed[1];
  const ordinaryCores = new Set();
  const normalized = [];

  for (const s of rawSenses) {
    const pos = Array.isArray(s) ? s[0] : '';
    const rawM = Array.isArray(s) ? s[1] : String(s);
    const m = cleanMeaningText(rawM);
    if (!m || /^\[[^\]]+\]\s*$/.test(m)) continue;
    normalized.push(pos ? [pos, m] : m);
    if (!/^\[[^\]]+\]/.test(m)) {
      const c = comparableCore(m);
      if (c) ordinaryCores.add(c);
    }
  }

  // Deduplicate exact pos+meaning or redundant domain tags that mirror ordinary meanings
  const seenKey = new Set();
  const seenOrdinaryMeaning = new Set();
  const deduped = [];
  const hasAnyOrdinary = normalized.some((s) => !isDomainSense(s));

  for (const s of normalized) {
    const pos = Array.isArray(s) ? s[0] : '';
    const m = Array.isArray(s) ? s[1] : String(s);
    const core = comparableCore(m);
    if (!core) continue;

    if (isDomainSense(s)) {
      // Drop pure redundant domain duplicates (e.g. "[计] 算法" right after "n. 算法")
      // while keeping domain senses that contribute distinct specialist meanings!
      if (hasAnyOrdinary && ordinaryCores.has(core)) {
        continue;
      }
      // Also drop low-value [网络] / [古] / [废] tags when ordinary senses already exist
      if (hasAnyOrdinary && /^\[(?:网络|古|废)\]/.test(m)) {
        continue;
      }
    } else {
      const posCore = `${pos}|${core}`;
      if (seenKey.has(posCore) || seenOrdinaryMeaning.has(core)) {
        continue;
      }
      seenKey.add(posCore);
      seenOrdinaryMeaning.add(core);
    }
    deduped.push(s);
  }

  // F5a: merge duplicate same-POS ordinary rows (e.g. floor's two `n.` rows).
  const hasDuplicatePos = deduped.some((s, index) => {
    if (!Array.isArray(s) || !s[0] || /^\[[^\]]+\]/.test(String(s[1]).trim())) return false;
    return deduped.findIndex((other) =>
      Array.isArray(other) && other[0] === s[0] && !/^\[[^\]]+\]/.test(String(other[1]).trim())
    ) !== index;
  });
  const mergedSenses = hasDuplicatePos ? mergeDuplicatePosRows(deduped) : deduped;

  // Ensure at least one sense remains
  const finalSenses = mergedSenses.length > 0 ? mergedSenses : rawSenses;
  if (JSON.stringify(finalSenses) !== JSON.stringify(rawSenses)) {
    packed[1] = finalSenses;
    sensesChanged = true;
  }

  return { ipaChanged, sensesChanged };
}
