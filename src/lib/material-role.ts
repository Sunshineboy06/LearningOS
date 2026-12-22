import type { ArticleSummary, MaterialRole } from './types';
import { detectBilingualDirection } from './translation-paragraphs';

export function classifyMaterial(a: Pick<ArticleSummary, 'kind' | 'spaceId' | 'sourceType' | 'title' | 'roleOverride' | 'readingNamespace'> &
  { sample?: string }): MaterialRole {
  if (a.readingNamespace === 'reading') return 'course-material';
  if (a.roleOverride) return a.roleOverride;
  if (a.spaceId || ['textbook','slides','notes','exercise'].includes(a.sourceType ?? '')) return 'course-material';
  return detectBilingualDirection(a.sample ?? '') === 'zh-en' ? 'course-material' : 'english-reading';
}
