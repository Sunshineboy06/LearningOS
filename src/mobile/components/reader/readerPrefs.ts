export type ReaderPaperTone = 'sky' | 'sepia' | 'night';

export const READER_PAPER_KEY = 'lo.mobile.reader.paper.v1';
export const READER_SIZE_KEY = 'lo.mobile.reader.size.v1';
export const READER_FONT_STEPS = [12.8, 16, 20, 25, 31.25] as const;

export const READER_PAPER_OPTIONS: ReadonlyArray<{
  value: ReaderPaperTone;
  label: string;
  ariaLabel: string;
}> = [
  { value: 'sky', label: '晴空', ariaLabel: '晴空纸白' },
  { value: 'sepia', label: '羊皮纸', ariaLabel: '护眼羊皮纸' },
  { value: 'night', label: '墨黑', ariaLabel: '深夜墨黑' }
];

function snapFontSize(value: number): number {
  return READER_FONT_STEPS.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a));
}

export function readReaderPaperTone(): ReaderPaperTone {
  try {
    const raw = localStorage.getItem(READER_PAPER_KEY);
    if (raw === 'sky' || raw === 'sepia' || raw === 'night') return raw;
  } catch {
    // storage unavailable
  }
  return 'sky';
}

export function readReaderFontSize(): number {
  try {
    const value = Number(localStorage.getItem(READER_SIZE_KEY));
    if (Number.isFinite(value) && value > 0) return snapFontSize(value);
  } catch {
    // storage unavailable
  }
  return 20;
}

export function saveReaderPaperTone(next: ReaderPaperTone): void {
  try {
    localStorage.setItem(READER_PAPER_KEY, next);
  } catch {
    // storage unavailable
  }
}

export function saveReaderFontSize(px: number): void {
  try {
    localStorage.setItem(READER_SIZE_KEY, String(px));
  } catch {
    // storage unavailable
  }
}

export function readerFontStepIndex(px: number): number {
  return Math.max(0, READER_FONT_STEPS.indexOf(snapFontSize(px) as (typeof READER_FONT_STEPS)[number]));
}

export function readerFontSizeLabel(px: number): string {
  if (px <= 12.8) return '小';
  if (px <= 16) return '偏小';
  if (px <= 20) return '标准';
  if (px <= 25) return '大';
  return '特大';
}
