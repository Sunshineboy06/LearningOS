import type { ThinkingMode } from '../lib';

export interface ThinkingModeMeta {
  id: ThinkingMode;
  label: string;
  hint: string;
  placeholder: string;
}

export const THINKING_MODES: ThinkingModeMeta[] = [
  { id: 'deep', label: '深度理解', hint: '讲直觉、定义的动机和知识间的联系', placeholder: '这一步为什么要这样定义？' },
  { id: 'direct', label: '直接解答', hint: '考前或着急时，直接给完整推导', placeholder: '把这道题完整推一遍' },
  { id: 'socratic', label: '启发引导', hint: '一次只给一步提示，自己往前走', placeholder: '我卡在第二步，给我一点提示' },
  { id: 'critique', label: '我来证，你挑错', hint: '先写下自己的思路或证明，AI 只查漏洞', placeholder: '贴上你的证明或思路…' },
  { id: 'explore', label: '探索追问', hint: '反例、边界条件、推广和不同解法', placeholder: '如果去掉这个条件还成立吗？' }
];

const KEY = 'lo.thinkingMode';

export function loadThinkingMode(): ThinkingMode {
  try {
    const stored = localStorage.getItem(KEY);
    if (THINKING_MODES.some((m) => m.id === stored)) return stored as ThinkingMode;
  } catch {
    // Storage unavailable.
  }
  return 'deep';
}

export function storeThinkingMode(mode: ThinkingMode): void {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    // Storage unavailable.
  }
}

export function thinkingModeMeta(mode: ThinkingMode): ThinkingModeMeta {
  return THINKING_MODES.find((m) => m.id === mode) ?? THINKING_MODES[0];
}
