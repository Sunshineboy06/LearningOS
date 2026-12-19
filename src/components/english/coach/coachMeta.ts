import type { EnglishCoachMode } from '../../../lib';

export type LegacyEnglishTab = 'writing' | 'translate' | 'speaking' | 'listening' | 'expressions';

export const COACH_MODES: EnglishCoachMode[] = [
  'listening',
  'speaking',
  'writing',
  'translation',
  'expressions'
];

export const MODE_LABELS: Record<EnglishCoachMode, string> = {
  listening: '听力',
  speaking: '口语',
  writing: '写作',
  translation: '翻译',
  expressions: '表达'
};

export const MODE_HINTS: Record<EnglishCoachMode, string> = {
  listening: '盲听与精听一段，再决定要不要做题',
  speaking: '跟读示范，录下来听回放',
  writing: '先写草稿，准备好后提交批改',
  translation: '把当前素材译成草稿，进度自动保存',
  expressions: '用收藏的表达和搭配来练习'
};

export const MODE_ICONS: Record<
  EnglishCoachMode,
  'headphones' | 'mic' | 'pen' | 'translate' | 'sparkles'
> = {
  listening: 'headphones',
  speaking: 'mic',
  writing: 'pen',
  translation: 'translate',
  expressions: 'sparkles'
};

export const COACH_EXAMPLES = [
  '精听一段',
  '写一篇作文',
  '练一段翻译',
  '用刚读的文章跟读',
  '复习表达'
];

export const LEGACY_TAB_MODE: Record<LegacyEnglishTab, EnglishCoachMode> = {
  writing: 'writing',
  translate: 'translation',
  speaking: 'speaking',
  listening: 'listening',
  expressions: 'expressions'
};

export function workbenchTitle(mode: EnglishCoachMode | null): string {
  switch (mode) {
    case 'listening':
      return '听力理解';
    case 'speaking':
      return '跟读与口语';
    case 'writing':
      return '主题写作';
    case 'translation':
      return '翻译练习';
    case 'expressions':
      return '表达陪练';
    default:
      return '练习';
  }
}

export function sessionLabel(session: {
  title?: string;
  mode: EnglishCoachMode;
}): string {
  const title = typeof session.title === 'string' ? session.title.trim() : '';
  if (title && title !== '新对话') return title;
  return `${MODE_LABELS[session.mode] ?? '英语'}练习`;
}
