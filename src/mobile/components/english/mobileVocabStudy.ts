import type {
  DictEntry,
  Rating,
  SavedWord,
  VocabBookToday,
  VocabBookWord,
  VocabWordMeta
} from '../../../lib';

export type VocabRating = 'forgot' | 'fuzzy' | 'remembered' | 'easy';

export interface VocabSenses {
  pos: string;
  meaning: string;
}

export interface VocabDeckCard {
  id?: string;
  word: string;
  phonetic?: string;
  definition?: string;
  senses?: VocabSenses[];
  example?: string;
  exampleZh?: string;
  tag?: string;
  kind?: 'new' | 'review';
  meta?: VocabWordMeta;
}

export interface VocabSenseGroup {
  pos: string;
  meanings: string[];
}

export interface VocabDomainSense {
  label: string;
  pos: string;
  meaning: string;
}

export interface VocabEntryShape {
  common: VocabSenseGroup[];
  domain: VocabDomainSense[];
  hasChinese: boolean;
}

export interface VocabMetaBadge {
  key: string;
  label: string;
  tone: string;
}

const DIFFICULTY_LABELS: Record<string, string> = {
  basic: '基础',
  core: '核心',
  advanced: '进阶',
  hard: '高阶'
};

const DOMAIN_RE = /^\[([^\[\]\r\n]{1,8})\]\s*(.*)$/;
const TRAILING_PUNCT_RE = /[。.;；\s]+$/;

export function cleanMeaning(raw: string | undefined | null): string {
  return String(raw ?? '')
    .replace(/\\[rn]/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function phoneticText(raw: string | undefined | null): string {
  const cleaned = cleanMeaning(raw);
  if (!cleaned) return '';
  const stripped = cleaned.replace(/^[/[\]]+|[/[\]]+$/g, '').trim();
  return stripped ? `/${stripped}/` : '';
}

function parseDomainMeaning(meaning: string): { label: string; meaning: string } | null {
  const cleaned = cleanMeaning(meaning);
  const match = DOMAIN_RE.exec(cleaned);
  if (!match) return null;
  const body = cleanMeaning(match[2]);
  if (!body) return null;
  return { label: match[1].trim(), meaning: body };
}

function groupSenses(senses: VocabSenses[] | undefined): VocabSenseGroup[] {
  const groups: VocabSenseGroup[] = [];
  for (const sense of senses ?? []) {
    const meaning = cleanMeaning(sense.meaning);
    if (!meaning) continue;
    const pos = cleanMeaning(sense.pos);
    const last = groups.find((group) => group.pos === pos);
    if (last) {
      if (!last.meanings.includes(meaning)) last.meanings.push(meaning);
    } else {
      groups.push({ pos, meanings: [meaning] });
    }
  }
  return groups;
}

export function shapeEntry(entry: Pick<DictEntry, 'senses'> | null | undefined): VocabEntryShape {
  const commonSenses: VocabSenses[] = [];
  const domain: VocabDomainSense[] = [];
  for (const sense of entry?.senses ?? []) {
    const cleaned = cleanMeaning(sense.meaning);
    if (!cleaned) continue;
    const parsed = parseDomainMeaning(cleaned);
    if (parsed) {
      domain.push({ ...parsed, pos: cleanMeaning(sense.pos) });
    } else {
      commonSenses.push({ pos: sense.pos, meaning: cleaned });
    }
  }
  const common = groupSenses(commonSenses);
  return { common, domain, hasChinese: common.length > 0 || domain.length > 0 };
}

function briefMeaning(meaning: string, maxParts = 2): string {
  const cleaned = cleanMeaning(meaning);
  const parts = cleaned.split(/[；;]\s*/).map((part) => part.trim()).filter(Boolean);
  if (parts.length <= maxParts) return cleaned.replace(TRAILING_PUNCT_RE, '');
  return parts.slice(0, maxParts).join('；').replace(TRAILING_PUNCT_RE, '');
}

export function summaryText(entry: Pick<DictEntry, 'senses'> | null | undefined, maxGroups = 2): string {
  const shape = shapeEntry(entry);
  const items: string[] = [];
  for (const group of shape.common) {
    if (items.length >= maxGroups) break;
    const meaning = group.meanings.map((item) => briefMeaning(item)).join('；');
    if (!meaning) continue;
    items.push(`${group.pos ? `${group.pos} ` : ''}${meaning}`);
  }
  if (items.length === 0) {
    for (const item of shape.domain) {
      if (items.length >= maxGroups) break;
      const meaning = briefMeaning(item.meaning);
      if (!meaning) continue;
      items.push(`${item.pos ? `${item.pos} ` : ''}[${item.label}] ${meaning}`);
    }
  }
  return items.join('；');
}

export function vocabMetaBadges(meta?: VocabWordMeta | null): VocabMetaBadge[] {
  if (!meta) return [];
  const badges: VocabMetaBadge[] = [];
  if (meta.examFrequency !== undefined && meta.examFrequency !== null) {
    badges.push({ key: 'exam', label: `真题 ${meta.examFrequency} 次`, tone: 'exam' });
  }
  if (meta.difficulty) {
    badges.push({
      key: 'difficulty',
      label: DIFFICULTY_LABELS[meta.difficulty] ?? meta.difficulty,
      tone: `diff-${meta.difficulty}`
    });
  }
  if (meta.cefr) {
    badges.push({ key: 'cefr', label: `CEFR ${meta.cefr}`, tone: 'cefr' });
  }
  if (meta.rank !== undefined && meta.rank !== null) {
    badges.push({ key: 'rank', label: `词频 #${meta.rank}`, tone: 'rank' });
  }
  return badges;
}

export function shuffleItems<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const value = next[i];
    next[i] = next[j];
    next[j] = value;
  }
  return next;
}

export function cardFromBookWord(item: VocabBookWord, kind?: 'new' | 'review'): VocabDeckCard {
  const phonetic = phoneticText(item.entry.phonetic);
  const definition = summaryText(item.entry);
  const tag = item.meta?.cefr
    ? `CEFR ${item.meta.cefr}`
    : item.meta?.examFrequency
      ? `真题 ${item.meta.examFrequency} 次`
      : undefined;
  return {
    id: item.word,
    word: item.word,
    phonetic: phonetic || undefined,
    definition,
    senses: (item.entry.senses ?? []).map((sense) => ({
      pos: sense.pos ?? '',
      meaning: sense.meaning ?? ''
    })),
    example: item.example,
    tag,
    kind: kind ?? 'new',
    meta: item.meta
  };
}

export function cardFromSavedWord(item: SavedWord): VocabDeckCard {
  const entry = item.entry;
  const phonetic = phoneticText(entry?.phonetic);
  return {
    id: item.word,
    word: item.word,
    phonetic: phonetic || undefined,
    definition: entry ? summaryText(entry) : undefined,
    senses: (entry?.senses ?? []).map((sense) => ({
      pos: sense.pos ?? '',
      meaning: sense.meaning ?? ''
    })),
    example: item.contexts?.[0]?.sentence,
    kind: 'review'
  };
}

export function buildStudyCards(today: VocabBookToday, due: SavedWord[] = []): VocabDeckCard[] {
  const cards = today.newWords.map((item) => cardFromBookWord(item, 'new'));
  const existing = new Set(cards.map((card) => card.word.toLowerCase()));
  for (const item of due) {
    if (!item?.word) continue;
    const key = item.word.toLowerCase();
    if (existing.has(key)) continue;
    existing.add(key);
    cards.push(cardFromSavedWord(item));
  }
  return cards;
}

/** Chinese-side prompt for list study: remove bracketed Latin hints and the headword itself. */
export function blindZhPrompt(
  card: Pick<VocabDeckCard, 'word' | 'senses' | 'definition'>,
  fallback = '（暂无释义）'
): string {
  const shape = shapeEntry({ senses: card.senses ?? [] });
  let text = shape.common.length
    ? shape.common.map((group) => group.meanings.join('；')).join('；')
    : shape.domain.map((item) => item.meaning).join('；');
  if (!text) text = cleanMeaning(card.definition);
  text = cleanMeaning(text);
  if (!text) return fallback;
  text = text.replace(/[（(][^（）()]*[A-Za-z][^（）()]*[）)]/g, '');
  const word = cleanMeaning(card.word);
  if (word) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(`(?<![A-Za-z])${escaped}(?![A-Za-z])`, 'gi'), '');
  }
  text = cleanMeaning(text).replace(/^[；，,、\s]+|[；，,、\s]+$/g, '');
  return text || fallback;
}

export function vocabRatingToFsrs(rating: VocabRating): Rating {  switch (rating) {
    case 'forgot':
      return 1;
    case 'fuzzy':
      return 2;
    case 'remembered':
      return 3;
    case 'easy':
      return 4;
  }
}

export function ratingLabel(rating: VocabRating): string {
  switch (rating) {
    case 'forgot':
      return '重来';
    case 'fuzzy':
      return '困难';
    case 'remembered':
      return '良好';
    case 'easy':
      return '简单';
  }
}
