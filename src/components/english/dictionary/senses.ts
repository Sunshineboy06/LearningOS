import type { DictEntry, Sense } from '../../../lib';

/**
 * Shared presentation rules for every dictionary surface (browser list, word card,
 * vocabulary card and list study). Data order is authoritative: we only normalise
 * whitespace, separate bracketed specialist labels ("[计] …") from ordinary senses,
 * and group consecutive senses by part of speech without reordering them.
 */

export interface SenseGroup {
  pos: string;
  meanings: string[];
}

export interface DomainSense {
  label: string;
  pos: string;
  meaning: string;
}

export interface EntryShape {
  common: SenseGroup[];
  domain: DomainSense[];
  english: SenseGroup[];
  hasChinese: boolean;
}

export interface SummaryItem {
  pos?: string;
  label?: string;
  meaning: string;
}

const DOMAIN_RE = /^\[([^\[\]\r\n]{1,8})\]\s*(.*)$/;
const TRAILING_PUNCT_RE = /[。.;；\s]+$/;

/** ECDICT occasionally leaves literal "\r"/"\n" escapes or newlines in a gloss. */
export function cleanMeaning(raw: string | undefined | null): string {
  return String(raw ?? '')
    .replace(/\\[rn]/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function parseDomainMeaning(meaning: string): { label: string; meaning: string } | null {
  const cleaned = cleanMeaning(meaning);
  const match = DOMAIN_RE.exec(cleaned);
  if (!match) return null;
  const body = cleanMeaning(match[2]);
  if (!body) return null;
  return { label: match[1].trim(), meaning: body };
}

export function groupSenses(senses: Sense[] | undefined): SenseGroup[] {
  const groups: SenseGroup[] = [];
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

export function shapeEntry(
  entry: Pick<DictEntry, 'senses' | 'enSenses'> | null | undefined
): EntryShape {
  const commonSenses: Sense[] = [];
  const domain: DomainSense[] = [];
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
  const english = groupSenses(entry?.enSenses);
  return {
    common,
    domain,
    english,
    hasChinese: common.length > 0 || domain.length > 0
  };
}

/** Shorten one gloss to its first one or two semicolon-separated senses. */
function briefMeaning(meaning: string, maxParts = 2): string {
  const cleaned = cleanMeaning(meaning);
  const parts = cleaned.split(/[；;]\s*/).map((part) => part.trim()).filter(Boolean);
  if (parts.length <= maxParts) return cleaned.replace(TRAILING_PUNCT_RE, '');
  return parts.slice(0, maxParts).join('；').replace(TRAILING_PUNCT_RE, '');
}

/**
 * The first one or two ordinary sense groups, used by list rows and blind prompts.
 * Falls back to specialist senses (keeping their label) when no ordinary sense exists.
 */
export function summaryItems(entry: DictEntry | null | undefined, maxGroups = 2): SummaryItem[] {
  const shape = shapeEntry(entry);
  const items: SummaryItem[] = [];
  for (const group of shape.common) {
    if (items.length >= maxGroups) break;
    const meaning = group.meanings.map((item) => briefMeaning(item)).join('；');
    if (!meaning) continue;
    items.push({ ...(group.pos ? { pos: group.pos } : {}), meaning });
  }
  if (items.length === 0) {
    for (const item of shape.domain) {
      if (items.length >= maxGroups) break;
      const meaning = briefMeaning(item.meaning);
      if (!meaning) continue;
      items.push({
        ...(item.pos ? { pos: item.pos } : {}),
        label: item.label,
        meaning
      });
    }
  }
  return items;
}

/** Plain text summary used inside aria labels or compact contexts. */
export function summaryText(entry: DictEntry | null | undefined, maxGroups = 2): string {
  return summaryItems(entry, maxGroups)
    .map((item) => `${item.pos ? `${item.pos} ` : ''}${item.meaning}`)
    .join('；');
}

export function totalSenseCount(entry: DictEntry | null | undefined): number {
  const shape = shapeEntry(entry);
  return (
    shape.common.reduce((sum, group) => sum + group.meanings.length, 0) +
    shape.domain.length
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Text shown on the Chinese side of blind study. Remove bracketed Latin hints and any
 * standalone occurrence of the headword/forms so the English answer cannot leak.
 */
export function blindZhPrompt(entry: DictEntry | null | undefined, fallback = '（暂无释义）'): string {
  if (!entry) return fallback;
  const shape = shapeEntry(entry);
  let text = shape.common.length
    ? shape.common.map((group) => group.meanings.join('；')).join('；')
    : shape.domain.map((item) => item.meaning).join('；');
  text = cleanMeaning(text);
  if (!text) return fallback;

  // Parenthetical English notes such as "（app）" or "（域名后缀 .com）" give the answer away.
  text = text.replace(/[（(][^（）()]*[A-Za-z][^（）()]*[）)]/g, '');
  const forms = new Set<string>();
  if (entry.word) forms.add(entry.word);
  for (const form of entry.forms ?? []) if (form) forms.add(form);
  const candidates = [...forms]
    .map((form) => form.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (const form of candidates) {
    text = text.replace(new RegExp(`(?<![A-Za-z])${escapeRegExp(form)}(?![A-Za-z])`, 'gi'), '');
  }
  text = cleanMeaning(text).replace(/^[；，,、\s]+|[；，,、\s]+$/g, '');
  return text || fallback;
}

/** Render IPA with exactly one pair of slashes; missing phonetics stay blank. */
export function phoneticText(raw: string | undefined | null): string {
  const cleaned = cleanMeaning(raw);
  if (!cleaned) return '';
  const stripped = cleaned.replace(/^[/[\]]+|[/[\]]+$/g, '').trim();
  return stripped ? `/${stripped}/` : '';
}

/** Single-line first meaning for compact summaries (e.g. saved word rows). */
export function primaryMeaningText(entry: DictEntry | null | undefined): string {
  const items = summaryItems(entry, 1);
  if (items.length === 0) return '暂无释义';
  const first = items[0];
  return `${first.pos ? `${first.pos} ` : ''}${first.label ? `[${first.label}] ` : ''}${first.meaning}`;
}

/** Detect an example sentence that matches the saved/current headword forms. */
export function exampleMatchesEntry(sentence: string | undefined | null, entry: Pick<DictEntry, 'word' | 'forms'>): boolean {
  const text = String(sentence ?? '').trim();
  if (!text) return false;
  const forms = new Set<string>([entry.word, ...(entry.forms ?? [])].filter(Boolean));
  for (const form of forms) {
    if (new RegExp(`(?<![A-Za-z])${escapeRegExp(form)}(?![A-Za-z])`, 'i').test(text)) return true;
  }
  return false;
}
