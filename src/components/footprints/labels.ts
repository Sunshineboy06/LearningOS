import type { GapKind, InquiryStatus } from '../../lib';

export const GAP_LABELS: Record<GapKind, string> = {
  concept_missing: '概念没学',
  misconception: '理解偏差',
  reasoning_gap: '推理断层',
  fluency: '还不熟练',
  curiosity: '主动追问原理'
};

export const STATUS_LABELS: Record<InquiryStatus, string> = {
  open: '待验证',
  understood: '懂了',
  verified: '能独立做对'
};

export function shortDate(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString('zh-CN', sameYear ? { month: 'numeric', day: 'numeric' } : { year: 'numeric', month: 'numeric', day: 'numeric' });
}
