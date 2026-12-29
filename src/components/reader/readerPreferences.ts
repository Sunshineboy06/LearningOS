export type ReaderPaperTone = 'sky' | 'sepia' | 'night';

export const READER_FONT_SIZE_KEY = 'lo.readerFontSize';
export const READER_PAPER_KEY = 'lo.readerPaper';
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

export function snapReaderFontSize(value: number): number {
  return READER_FONT_STEPS.reduce((a, b) => (Math.abs(b - value) < Math.abs(a - value) ? b : a));
}

export function readReaderPaperTone(): ReaderPaperTone {
  try {
    const raw = localStorage.getItem(READER_PAPER_KEY);
    if (raw === 'sky' || raw === 'sepia' || raw === 'night') return raw;
  } catch {
    // Storage may be unavailable.
  }
  return 'sky';
}

export function saveReaderPaperTone(next: ReaderPaperTone): void {
  try {
    localStorage.setItem(READER_PAPER_KEY, next);
  } catch {
    // Storage may be unavailable.
  }
}

export function readReaderFontSize(fallback = 19): number {
  try {
    const raw = Number(localStorage.getItem(READER_FONT_SIZE_KEY));
    const min = READER_FONT_STEPS[0];
    const max = READER_FONT_STEPS[READER_FONT_STEPS.length - 1];
    if (Number.isFinite(raw) && raw >= min && raw <= max) return Math.round(raw * 100) / 100;
  } catch {
    // Storage may be unavailable.
  }
  return fallback;
}

export function saveReaderFontSize(px: number): void {
  try {
    localStorage.setItem(READER_FONT_SIZE_KEY, String(px));
  } catch {
    // Storage may be unavailable.
  }
}

export function readerFontSizeLabel(px: number): string {
  if (px <= 12.8) return '小';
  if (px <= 16) return '偏小';
  if (px <= 20) return '标准';
  if (px <= 25) return '大';
  return '特大';
}
