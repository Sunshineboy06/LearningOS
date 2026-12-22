import { auditMathMarkdown } from './markdown';
import { repairGarbledText } from './text-garble';

/**
 * Permissive review prompt: it may only fix garbled text and broken LaTeX/math typesetting.
 * It must never impose a specific overall output format, template or length.
 */
export const AI_REVIEW_PROMPT = `你是 AI 输出的校对与审核助手。请通读下面的文本，检查两类问题并修复：
1. 乱码、编码错误、替换符或异常控制字符；
2. LaTeX / 数学公式的语法、定界符、上下标、环境配对、括号或排版错误，确保公式能被正确解析和渲染，不出现原始命令、残缺公式或乱码。

审核原则：
- 只修复真正有问题的乱码和公式/排版；正常内容不要改写或删减。
- 不限制输出格式：原文是什么结构、语言、版式、风格，就保持什么；可以使用 Markdown、表格、列表、代码块、HTML 或其他清晰格式，不要强行套模板。
- 不要添加开场白、解释或结尾说明，只完整输出校对后的全文。`;

export type AiRepairFn = (text: string, issues: string[]) => Promise<string>;

export interface TextReviewResult {
  text: string;
  ok: boolean;
  issues: string[];
  repaired: boolean;
  aiReviewed: boolean;
}

function localCheck(text: string): { text: string; issues: string[]; fatal: string[]; changed: boolean } {
  const garbled = repairGarbledText(text);
  const math = auditMathMarkdown(garbled.text);
  const fatal = [...math.fatal];
  if (garbled.remaining) fatal.push('garbled-text');
  const issues = [...new Set([...fatal, ...math.warnings])];
  return { text: math.normalized, issues, fatal, changed: garbled.repaired || math.changed };
}

/**
 * Reviews generated text before it is shown or saved:
 * 1. deterministic local mojibake repair and LaTeX normalization/audit;
 * 2. one AI proofreading pass only when local checks still find problems;
 * 3. final local check. `ok` is false only when fatal garble/math issues remain.
 */
export async function reviewGeneratedText(
  input: string,
  opts: { repair?: AiRepairFn; signal?: AbortSignal } = {}
): Promise<TextReviewResult> {
  let state = localCheck(typeof input === 'string' ? input : '');
  let repaired = state.changed;
  let aiReviewed = false;

  if (state.issues.length > 0 && opts.repair && !opts.signal?.aborted) {
    try {
      const fixedRaw = await opts.repair(state.text, state.issues);
      if (fixedRaw && fixedRaw.trim()) {
        const fixed = localCheck(fixedRaw);
        const improved =
          fixed.fatal.length < state.fatal.length ||
          (fixed.fatal.length === state.fatal.length && fixed.issues.length < state.issues.length);
        if (improved) {
          state = fixed;
          repaired = true;
          aiReviewed = true;
        }
      }
    } catch (error) {
      if (opts.signal?.aborted) throw error;
    }
  }

  return {
    text: state.text,
    ok: state.fatal.length === 0,
    issues: state.issues,
    repaired,
    aiReviewed
  };
}

/** Local-only review for structured/JSON payloads where an extra prose repair call is unsafe. */
export function reviewTextLocally(input: string): TextReviewResult {
  const state = localCheck(typeof input === 'string' ? input : '');
  return {
    text: state.text,
    ok: state.fatal.length === 0,
    issues: state.issues,
    repaired: state.changed,
    aiReviewed: false
  };
}
