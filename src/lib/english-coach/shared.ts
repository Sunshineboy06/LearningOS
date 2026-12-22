import type { Block, EnglishCoachLevel, EnglishCoachMode } from '../types';

export const MODES: readonly EnglishCoachMode[] = ['listening', 'speaking', 'writing', 'translation', 'expressions'];
export const MODE_SET = new Set<string>(MODES);

export const MODE_LABELS: Record<EnglishCoachMode, string> = {
  listening: '听力',
  speaking: '口语跟读',
  writing: '写作',
  translation: '翻译',
  expressions: '表达'
};

export const LEVELS: readonly EnglishCoachLevel[] = [
  'cet4', 'cet6', 'ielts', 'toefl', 'kaoyan', 'b1', 'b2', 'c1', 'general'
];
export const LEVEL_SET = new Set<string>(LEVELS);

export const MATERIAL_SOURCES = new Set<string>(['reading', 'text', 'generated', 'attempt']);
export const DEFAULT_SESSION_TITLE = '新对话';
export const FALLBACK_REPLY = '你可以直接告诉我当前材料里想弄懂的句子，或选择精听、跟读、翻译、写作、表达；未配置 AI 时也可直接使用朗读、切模式和查词。';
export const CLARIFY_OPTIONS = ['精听', '跟读', '翻译', '写作', '表达'];

let lastStamp = 0;

/** Monotonic timestamp so successive edits keep a stable "latest first" order within one tick. */
export function nextStamp(...previous: number[]): number {
  const floor = previous.reduce((max, value) => (Number.isFinite(value) ? Math.max(max, value + 1) : max), 0);
  lastStamp = Math.max(Date.now(), floor, lastStamp + 1);
  return lastStamp;
}

export function requireMode(mode: unknown): EnglishCoachMode {
  if (typeof mode !== 'string' || !MODE_SET.has(mode)) throw new Error('不支持的练习模式');
  return mode as EnglishCoachMode;
}

export function normalizeLevel(level: unknown): EnglishCoachLevel | undefined {
  if (typeof level !== 'string') return undefined;
  const clean = level.trim().toLowerCase();
  return LEVEL_SET.has(clean) ? (clean as EnglishCoachLevel) : undefined;
}

export function cleanBlocks(blocks: Block[] | undefined): Block[] {
  if (!Array.isArray(blocks)) return [];
  return blocks
    .filter((block): block is Block => Boolean(block) && typeof block.text === 'string' && block.text.trim().length > 0)
    .map((block) => ({ type: block.type, text: block.text }));
}

export function textBlocks(text: string | undefined): Block[] {
  if (typeof text !== 'string') return [];
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => ({ type: 'p' as const, text: line }));
}

export function materialTitleFromBlocks(blocks: Block[]): string {
  for (const block of blocks) {
    for (const line of block.text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed) return Array.from(trimmed).slice(0, 24).join('');
    }
  }
  return '未命名材料';
}

export function splitParagraphs(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const byBlank = normalized.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
  if (byBlank.length > 1) return byBlank;
  return normalized.split(/\n/).map((line) => line.trim()).filter(Boolean);
}

export function splitSentences(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const matches = clean.match(/[^.!?。！？]+(?:[.!?。！？]+|$)/g);
  return (matches ?? [clean]).map((item) => item.trim()).filter(Boolean);
}

export function countEnglishWords(blocks: Block[]): number {
  return blocks.reduce((sum, block) => sum + (block.text.match(/[A-Za-z][A-Za-z'-]*/g)?.length ?? 0), 0);
}
