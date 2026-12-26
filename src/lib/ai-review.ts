import { auditMathMarkdown } from './markdown';
import { DIAGRAM_FENCE, diagramPromptGuide, parseDiagramSpec } from './diagram';
import { SCENE3D_FENCE, SCENE3D_PROMPT_GUIDE, parseScene3DSpec } from './scene3d';
import { VISUAL_FENCE, VISUAL_PROMPT_GUIDE, parseVisualSpec } from './visual/sandbox';
import { repairGarbledText } from './text-garble';

/**
 * Permissive review prompt: it may only fix garbled text and broken LaTeX/math typesetting.
 * It must never impose a specific overall output format, template or length.
 */
export const AI_REVIEW_PROMPT = `你是 AI 输出的校对与审核助手。请通读下面的文本，检查以下问题并修复：
1. 乱码、编码错误、替换符或异常控制字符；
2. LaTeX / 数学公式的语法、定界符、上下标、环境配对、括号或排版错误，确保公式能被正确解析和渲染，不出现原始命令、残缺公式或乱码；
3. \`\`\`lo-visual 交互图解中的外链/未闭合/禁用标签错误，以及旧式 \`\`\`lo-diagram 或 \`\`\`lo-scene3d 代码块里的 JSON 校验错误（lo-scene3d 的图元 kind 为 point/line/arrow/vector/curve/vectorField/surface/plane/sphere/cylinder/cone/box/face/label）；
4. 本轮用户明确要求画图，但回答缺少可渲染的 \`\`\`lo-visual（三维为 \`\`\`lo-scene3d）图块，或只用 ASCII / 字符画代替图示：依据回答内容生成一个离线精装的交互图解替换字符画，保留其余讲解；不要声称没有绘图工具。

审核原则：
- 只修复真正有问题的乱码、公式/排版或图示；正常内容不要改写或删减。
- 图块有校验错误时，按报错只修正对应外链/语法/字段，保持原图的含义、数据与交互逻辑不变。
- 若问题指出缺少图示或只有 ASCII 字符画，优先补上离线可交互的 \`\`\`lo-visual（三维用 \`\`\`lo-scene3d），保持原意。
- 不限制输出格式：原文是什么结构、语言、版式、风格，就保持什么；可以使用 Markdown、表格、列表、代码块、HTML 或其他清晰格式，不要强行套模板。
- 不要添加开场白、解释或结尾说明，只完整输出校对后的全文。`;

export type AiRepairFn = (text: string, issues: string[]) => Promise<string>;

export interface DiagramRequirement {
  is3D?: boolean;
}

/** Builds the repair system prompt, adding the diagram schema only when a diagram issue is present. */
export function reviewRepairPrompt(issues: string[]): string {
  const diagramIssues = issues.filter((issue) => issue.includes('【图示校验】'));
  const guides: string[] = [];
  if (diagramIssues.some((issue) => issue.includes(SCENE3D_FENCE))) guides.push(SCENE3D_PROMPT_GUIDE);
  if (diagramIssues.some((issue) => issue.includes(VISUAL_FENCE))) guides.push(VISUAL_PROMPT_GUIDE);
  if (diagramIssues.some((issue) => issue.includes(DIAGRAM_FENCE))) guides.push(diagramPromptGuide());
  const guide = guides.join('\n\n');
  return `${AI_REVIEW_PROMPT}${guide ? '\n\n以下是图示格式规范，仅用于生成或修正图块本身，不要因此删掉原文其他讲解：\n' + guide : ''}\n本次审核发现的问题：${issues.slice(0, 12).join('；')}`;
}

export interface TextReviewResult {
  text: string;
  ok: boolean;
  issues: string[];
  repaired: boolean;
  aiReviewed: boolean;
}

interface BrokenDiagramFence {
  fullMatch: string;
  start: number;
  end: number;
  kind: 'visual' | 'diagram' | 'scene3d';
  label: string;
  issue: string;
}

const VISUAL_LANGS = [VISUAL_FENCE, 'lo_visual', 'lo-widget', 'lo-interactive'];

function findBrokenDiagramFences(text: string): BrokenDiagramFence[] {
  const broken: BrokenDiagramFence[] = [];
  const fenceRe = /```[ \t]*([A-Za-z][\w-]*)[ \t]*\r?\n([\s\S]*?)```/g;
  for (const match of text.matchAll(fenceRe)) {
    const lang = match[1].trim().toLowerCase();
    const kind = VISUAL_LANGS.includes(lang)
      ? 'visual'
      : lang === SCENE3D_FENCE || lang === 'scene3d' || lang === 'lo_scene3d' || lang === 'lo-scene-3d'
        ? 'scene3d'
        : lang === DIAGRAM_FENCE || lang === 'diagram' || lang === 'lo_diagram'
          ? 'diagram'
          : null;
    if (!kind) continue;
    const code = match[2].trim();
    const label = kind === 'visual' ? VISUAL_FENCE : kind === 'scene3d' ? SCENE3D_FENCE : DIAGRAM_FENCE;
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (!code) {
      broken.push({ fullMatch: match[0], start, end, kind, label, issue: `【图示校验】${label} 内容为空` });
      continue;
    }
    const parsed = kind === 'visual'
      ? parseVisualSpec(code)
      : kind === 'scene3d'
        ? parseScene3DSpec(code)
        : parseDiagramSpec(code);
    if (!parsed.ok) {
      broken.push({ fullMatch: match[0], start, end, kind, label, issue: `【图示校验】${label} 渲染失败：${parsed.error}` });
    }
  }
  return broken;
}

export function diagramFenceIssues(text: string): string[] {
  const issues = findBrokenDiagramFences(text).map((item) => item.issue);
  const fenceRe = /```[ \t]*([A-Za-z][\w-]*)[ \t]*\r?\n([\s\S]*?)```/g;
  const remaining = text.replace(fenceRe, '');
  const openFence = /```[ \t]*(lo-visual|lo-widget|lo-interactive|lo-diagram|lo-scene3d)[ \t]*\r?\n/i.exec(remaining);
  if (openFence) issues.push(`【图示校验】${openFence[1].toLowerCase()} 代码块没有闭合或内容没有写完`);
  // Also validate block-level HTML figure JSON specs when present.
  const blockSpecRe = /<figure\b[^>]*\bdata-lo-kind\s*=\s*["'](diagram|scene3d)["'][^>]*>[\s\S]*?<pre\b[^>]*class\s*=\s*["'][^"']*\blo-figure-spec\b[^"']*["'][^>]*>([\s\S]*?)<\/pre>[\s\S]*?<\/figure>/gi;
  for (const match of remaining.matchAll(blockSpecRe)) {
    const kind = match[1].toLowerCase() === 'scene3d' ? 'scene3d' : 'diagram';
    const raw = match[2].trim();
    const label = kind === 'scene3d' ? SCENE3D_FENCE : DIAGRAM_FENCE;
    const parsed = kind === 'scene3d' ? parseScene3DSpec(raw) : parseDiagramSpec(raw);
    if (!parsed.ok) issues.push(`【图示校验】${label} 渲染失败：${parsed.error}`);
  }
  return issues;
}

const DIAGRAM_LANGS = [DIAGRAM_FENCE, 'diagram', 'lo_diagram', ...VISUAL_LANGS];
const SCENE3D_LANGS = [SCENE3D_FENCE, 'scene3d', 'lo_scene3d', 'lo-scene-3d'];

function hasFence(text: string, langs: readonly string[]): boolean {
  for (const match of text.matchAll(/```[ \t]*([A-Za-z][\w-]*)/g)) {
    if (langs.includes(match[1].toLowerCase())) return true;
  }
  return false;
}

function diagramRequirementIssues(text: string, requirement?: DiagramRequirement): string[] {
  if (!requirement) return [];
  if (requirement.is3D) {
    if (hasFence(text, SCENE3D_LANGS)) return [];
    return [`【图示校验】本轮用户明确要求三维/立体图示，但回答缺少可渲染的 \`\`\`${SCENE3D_FENCE} 图块；请根据回答内容生成一个合法的 ${SCENE3D_FENCE} JSON 图块，替换纯文字或 ASCII 字符画，保留其余讲解`];
  }
  if (hasFence(text, DIAGRAM_LANGS)) return [];
  return [`【图示校验】本轮用户明确要求画图，但回答缺少可渲染的 \`\`\`${VISUAL_FENCE}（或 ${DIAGRAM_FENCE}）图块；请根据回答内容生成一个合法的交互图解，替换纯文字或 ASCII 字符画，保留其余讲解`];
}

function localCheck(text: string, requirement?: DiagramRequirement): {
  text: string;
  issues: string[];
  fatal: string[];
  mathWarnings: string[];
  changed: boolean;
} {
  const garbled = repairGarbledText(text);
  const math = auditMathMarkdown(garbled.text);
  const diagrams = [
    ...diagramFenceIssues(math.normalized),
    ...diagramRequirementIssues(math.normalized, requirement)
  ];
  const fatal = [...math.fatal];
  if (garbled.remaining) fatal.push('garbled-text');
  const issues = [...new Set([...fatal, ...math.warnings, ...diagrams])];
  return { text: math.normalized, issues, fatal, mathWarnings: math.warnings, changed: garbled.repaired || math.changed };
}

/**
 * Reviews generated text before it is shown or saved:
 * 1. deterministic local mojibake repair and LaTeX normalization/audit;
 * 2. localized single-fence repair when only broken diagram fence(s) exist in a long answer,
 *    avoiding expensive full-document rewrites and truncation risk;
 * 3. otherwise one full AI proofreading pass only when local checks still find problems;
 * 4. final local check. `ok` is false only when fatal garble/math issues remain.
 */
export async function reviewGeneratedText(
  input: string,
  opts: {
    repair?: AiRepairFn;
    signal?: AbortSignal;
    requiredDiagram?: DiagramRequirement;
    /** Called right before the repair model request so the host can show a checking state. */
    onRepair?: (issues: string[]) => void;
  } = {}
): Promise<TextReviewResult> {
  let state = localCheck(typeof input === 'string' ? input : '', opts.requiredDiagram);
  let repaired = state.changed;
  let aiReviewed = false;

  if (state.issues.length > 0 && opts.repair && !opts.signal?.aborted) {
    try {
      const brokenFences = findBrokenDiagramFences(state.text);
      const diagramIssueCount = state.issues.filter((issue) => issue.startsWith('【图示校验】')).length;
      const onlyBrokenFences =
        state.fatal.length === 0 &&
        brokenFences.length === 1 &&
        diagramIssueCount === brokenFences.length &&
        state.issues.every((issue) => issue.startsWith('【图示校验】') || state.mathWarnings.includes(issue)) &&
        state.text.length > 1600;

      if (onlyBrokenFences) {
        const target = brokenFences[0];
        opts.onRepair?.([target.issue]);
        const fixedBlock = await opts.repair(target.fullMatch, [target.issue]);
        if (fixedBlock && fixedBlock.trim()) {
          const fenceMatch = /```[ \t]*([A-Za-z][\w-]*)[ \t]*\r?\n[\s\S]*?```/.exec(fixedBlock);
          const candidate = fenceMatch
            ? state.text.slice(0, target.start) + fenceMatch[0] + state.text.slice(target.end)
            : fixedBlock;
          const fixed = localCheck(candidate, opts.requiredDiagram);
          const improved =
            fixed.fatal.length < state.fatal.length ||
            (fixed.fatal.length === state.fatal.length && fixed.issues.length < state.issues.length);
          if (improved) {
            state = fixed;
            repaired = true;
            aiReviewed = true;
          }
        }
      } else {
        opts.onRepair?.(state.issues);
        const fixedRaw = await opts.repair(state.text, state.issues);
        if (fixedRaw && fixedRaw.trim()) {
          const fixed = localCheck(fixedRaw, opts.requiredDiagram);
          const improved =
            fixed.fatal.length < state.fatal.length ||
            (fixed.fatal.length === state.fatal.length && fixed.issues.length < state.issues.length);
          if (improved) {
            state = fixed;
            repaired = true;
            aiReviewed = true;
          }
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
