import { ARTIFACT_CONTINUATION_MARKER, isArtifactRequest, isDocumentRequest } from './companion';
import type { IceToolStep } from './types';

export { isArtifactRequest, isDocumentRequest };

/**
 * Heuristic output acceptance for long study-artifact tasks (讲义 / 总结 / 模拟题 / 试卷).
 *
 * Counting rules (kept deliberately simple so they are testable):
 * - chars: every non-whitespace character (whitespace, zero-width and control chars removed)
 *   across the final reply plus unique written files. Duplicate files (same path or identical
 *   normalized content) count once. If the reply is the full file text (or a file is contained
 *   in the reply), only the larger copy counts. Partial overlaps may still be counted twice.
 * - chineseChars: CJK Unified Ideographs (U+3400–4DBF, U+4E00–9FFF) in the same unique sources.
 * - sections: Markdown ATX headings (`# ...`) and common Chinese headings at line start
 *   (`第X章/讲/节/部分/单元/篇/课` followed by a boundary). Identical headings (normalized by
 *   whitespace, case and Arabic/Chinese chapter numbers) count once; headings inside code fences
 *   are ignored and ordinary prose lines are not matched.
 * - questions: line-leading patterns `1.` / `1、` / `（1）` / `第1题` / `例1`. Lines inside code
 *   fences and numbered items under a standalone answer/analysis heading
 *   (`答案`, `参考答案`, `解析`, `详细解答`) are skipped, and `1.5` is not a question number.
 * - hasAnswers: presence of answer/analysis markers such as `答案：`, `参考答案`, `【解析】`,
 *   `详细解答`, `答案与解析`; `解答题` alone is not an answer marker.
 * - requested counts: only explicit numbers adjacent to the unit (e.g. `10道题`, `5章`,
 *   `5道选择题和5道填空题`) are used. References like `第3章` / `第5题` are ignored, and when no
 *   reliable target is parsed no missing count is reported.
 */

export type ArtifactFileKind = 'file' | 'pdf' | 'article' | 'note';

export interface ArtifactFileRef {
  kind: ArtifactFileKind;
  label: string;
  path?: string;
  /** Same-origin hash route only (never an externally fabricated URL). */
  url?: string;
  id?: string;
  articleId?: string;
  spaceId?: string;
  chars?: number;
  size?: number;
  mode?: string;
}

export interface ArtifactTargets {
  questions?: number;
  chapters?: number;
  chars?: number;
  answers: boolean;
}

export interface ArtifactMissing {
  questions: number;
  chapters: number;
  answers: boolean;
}

export interface ArtifactReview {
  /** True when the request is a long study-artifact task (not a normal Q&A or plain save action). */
  required: boolean;
  /** Unique non-whitespace characters across reply + merged written files. */
  chars: number;
  chineseChars: number;
  replyChars: number;
  fileChars: number;
  sections: number;
  questions: number;
  hasAnswers: boolean;
  missingChars: number;
  omissions: number;
  dialogueResidue: number;
  files: ArtifactFileRef[];
  targets: ArtifactTargets;
  missing: ArtifactMissing;
  missingHints: string[];
  flashModel: boolean;
}

export interface ArtifactReviewInput {
  request: string;
  reply?: string;
  steps?: readonly IceToolStep[];
  /** Actual workspace file contents keyed by path; takes precedence over step args. */
  fileTexts?: Record<string, string> | Map<string, string>;
  model?: string;
}

const TEXT_FILE_EXT = /\.(?:md|markdown|html?|txt)$/i;
const CN_HEADING = /^(?:\*\*)?\s*第\s*([零〇一二两三四五六七八九十百\d]+)\s*(章|讲|节|部分|单元|篇|课)(?:\s|\*\*|$|[：:、.．·—-])/;
const QUESTION_TYPES = '(?:单选|多选|选择|填空|判断|计算|解答|证明|简答|应用|综合|论述|名词解释|分析|编程|实验|模拟|练习|真题|自测|测验|考试|课后)';
const NUM_TOKEN = '(?:\\d{1,4}|[零〇一二两三四五六七八九十百]{1,4})';
const ANSWER_MARKER = /参考答案|【\s*(?:参考)?答案\s*】|(?:参考)?答案\s*[:：]|答案与解析|答案及解析|答案解析|【\s*解析\s*】|(?:详细)?解析\s*[:：]|解析如下|详细解答(?!题)|(?:^|\n)\s*(?:#{1,6}\s*)?答案\s*[ \t]*(?:\n|$)/;
const PURE_SAVE_ACTION = /^\s*(?:请|帮我|帮忙|麻烦)?\s*(?:把|将).{0,24}(?:保存|存|写入|记|收藏|添加|导入)(?:到|进|为|成).{0,12}(?:笔记|知识库|资料库|错题本|复习|闪卡)/;
const REQUIRES_ANSWER = /(?:含|带|附|配|包括|包含|给出|需要|要求).{0,8}(?:参考)?(?:答案|解析|解答)|(?:参考)?(?:答案|解析|解答).{0,4}(?:齐全|完整|另附|附后)/;
const QUESTION_TASK_HINT = /(?:模拟题|试卷|卷子|练习题|习题|自测题)/;

export const ARTIFACT_CONTINUE_PROMPT =
  `${ARTIFACT_CONTINUATION_MARKER}与当前文档技能，在原文件/原格式上继续补全这份资料：逐项补齐缺章、缺题、字数不足、答案解析、来源标注和疑似省略处，清理“你刚发的/上一条消息/如果需要我可以继续”等对话残留，使文档独立可读；保持已有文件和内容不丢失，不更换文件格式；写完后报告补齐了哪些章节、题目与字数，以及文件或 PDF 入口。`;

const OMISSION_RE = /(?:（\s*略\s*）|\(\s*略\s*\)|其余同理|其余略|此处省略|以下省略|不再赘述|自行补充|从略|略去|省略(?:其余|剩余|若干|部分|以下)|(?:步骤|证明|过程|解析|答案|题目|内容)[^，。；\n]{0,6}(?:略|省略|从略)|(?:^|[\s：:])略(?=$|[\s。；，]))/g;
const DIALOGUE_RESIDUE_RE = /(?:根据你(?:刚刚|刚才|之前)?(?:发来|发给|给出|提供|上传|给)的?|你(?:刚刚|刚才|之前)(?:发来|发给|给出|提供|上传|问|说)的?(?:内容|消息|试卷|资料|题目|问题)?|上一条(?:消息|回复|回答)|上一轮(?:对话|回复|回答)|(?:正如|如)我(?:刚刚|刚才)(?:所说|提到)|(?:如果|若)你?需?要[，,]?\s*(?:我|可以|继续)|如果需要我(?:继续|可以|帮你)?|需要我(?:继续|帮|为)|我可以(?:继续|帮你|为你)|请随时告诉我|欢迎(?:继续)?提问|希望这(?:份|个|篇)?(?:文档|资料|回答|内容)?对你有(?:所)?帮助|下面(?:是|为)我(?:为|给)你(?:生成|整理|写|准备)的|本(?:次)?回答|作为(?:一个)?\s*AI|我是\s*AI)/gi;
const HTML_BLOCK_RE = /<\/?(?:article|section|h[1-6]|p|div|ul|ol|li|table|thead|tbody|tr|td|th|blockquote|pre|header|nav)\b/i;

/** Turns generated HTML documents into Markdown-like plain text so counts and structure checks stay meaningful. */
function plainForMetrics(text: string): string {
  if (!HTML_BLOCK_RE.test(text)) return text;
  return text
    .replace(/<\s*h([1-6])[^>]*>/gi, (_m, level: string) => `\n${'#'.repeat(Number(level))} `)
    .replace(/<\s*li[^>]*>/gi, '\n- ')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/\s*(?:h[1-6]|p|li|div|section|article|tr|table|blockquote|pre|header|nav|ul|ol)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function parseTargetChars(request: string): number | undefined {
  if (!request.trim()) return undefined;
  const text = request.normalize('NFKC');
  const values: number[] = [];
  const upperContext = (start: number, matched: string) => {
    const before = text.slice(Math.max(0, start - 14), start);
    const after = text.slice(start + matched.length, start + matched.length + 10);
    return /(?:不超过|至多|最多|不多于|以内|以下|(?<!不)(?:少于|小于))\s*$/.test(before) || /^\s*(?:以内|以下|之内)/.test(after);
  };
  for (const match of text.matchAll(/(\d{2,5})\s*(?:个)?(?:汉字|字)/g)) {
    const start = match.index ?? 0;
    if (upperContext(start, match[0])) continue;
    const value = Number(match[1]);
    if (Number.isFinite(value) && value > 0) values.push(value);
  }
  for (const match of text.matchAll(/(\d+(?:\.\d+)?)\s*(千|万)\s*字/g)) {
    const start = match.index ?? 0;
    if (upperContext(start, match[0])) continue;
    const unit = match[2] === '万' ? 10000 : 1000;
    const value = Math.round(Number(match[1]) * unit);
    if (Number.isFinite(value) && value > 0) values.push(value);
  }
  return values.length ? Math.max(...values) : undefined;
}

function countOmissions(text: string): number {
  return text.match(OMISSION_RE)?.length ?? 0;
}

function countDialogueResidue(text: string): number {
  return text.match(DIALOGUE_RESIDUE_RE)?.length ?? 0;
}

export function isFlashModel(model: string | undefined | null): boolean {
  return typeof model === 'string' && /flash/i.test(model);
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function basename(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

function stepSucceeded(step: IceToolStep): boolean {
  if (!step || typeof step !== 'object') return false;
  if (step.result && typeof step.result === 'object') return step.result.ok === true;
  return step.status === 'done';
}

function stepData(step: IceToolStep): Record<string, unknown> {
  if (!step.result || typeof step.result !== 'object' || step.result.ok !== true) return {};
  return asRecord(step.result.data);
}

function safeLocalUrl(value: unknown): string | undefined {
  const raw = asString(value);
  if (!raw) return undefined;
  if (raw.startsWith('#/') || raw.startsWith('/')) return raw;
  return undefined;
}

function readRoute(id: string): string {
  return `#/read/${encodeURIComponent(id)}`;
}

function noteRoute(id: string): string {
  return `#/footprints?tab=notes&note=${encodeURIComponent(id)}`;
}

function normalizePathKey(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '').trim();
}

/**
 * Paths that were written as text files in successful steps, in first-seen order.
 * The UI can read these from the Ice workspace so appends are merged from the real file.
 */
export function artifactWorkspacePaths(steps?: readonly IceToolStep[] | null): string[] {
  if (!Array.isArray(steps)) return [];
  const seen = new Set<string>();
  const paths: string[] = [];
  for (const step of steps) {
    if (!step || typeof step !== 'object' || !stepSucceeded(step)) continue;
    if (step.name !== 'files.write' && step.name !== 'files.patch' && step.name !== 'files.move') continue;
    const data = stepData(step);
    const args = asRecord(step.args);
    const path = asString(data.path) || asString(args.path);
    if (!path || !TEXT_FILE_EXT.test(path)) continue;
    const key = normalizePathKey(path);
    if (seen.has(key)) continue;
    seen.add(key);
    paths.push(path);
  }
  return paths;
}

/**
 * Rebuilds written text files from step arguments, merging repeated `files.write` steps
 * (create/overwrite resets, append concatenates) instead of keeping only the last chunk.
 */
export function collectWrittenFileTexts(steps?: readonly IceToolStep[] | null): Map<string, string> {
  const merged = new Map<string, string>();
  if (!Array.isArray(steps)) return merged;
  for (const step of steps) {
    if (!step || typeof step !== 'object' || !stepSucceeded(step) || step.name !== 'files.write') continue;
    const data = stepData(step);
    const args = asRecord(step.args);
    const path = asString(data.path) || asString(args.path);
    if (!path) continue;
    const content = typeof args.content === 'string' ? args.content : '';
    const rawMode = asString(data.mode) || asString(args.mode);
    const mode = rawMode === 'append'
      ? 'append'
      : rawMode === 'overwrite' || args.overwrite === true
        ? 'overwrite'
        : 'create';
    const key = normalizePathKey(path);
    if (mode === 'append') {
      merged.set(key, (merged.get(key) ?? '') + content);
    } else {
      merged.set(key, content);
    }
  }
  return merged;
}

function extractFileRefs(steps?: readonly IceToolStep[] | null): ArtifactFileRef[] {
  if (!Array.isArray(steps)) return [];
  const refs: ArtifactFileRef[] = [];
  const index = new Map<string, number>();
  const add = (ref: ArtifactFileRef) => {
    if (!ref.label && !ref.path && !ref.url) return;
    const key = ref.kind === 'article' && ref.id
      ? `article:${ref.id}`
      : ref.path
        ? `path:${normalizePathKey(ref.path)}`
        : ref.url
          ? `url:${ref.url}`
          : ref.id
            ? `id:${ref.id}`
            : `${ref.kind}:${ref.label}`;
    const existing = index.get(key);
    if (existing === undefined) {
      index.set(key, refs.length);
      refs.push(ref);
      return;
    }
    const previous = refs[existing];
    refs[existing] = {
      ...previous,
      ...ref,
      kind: previous.kind === 'pdf' || ref.kind === 'pdf' ? 'pdf' : ref.kind,
      label: ref.label || previous.label,
      ...(previous.url || ref.url ? { url: previous.url ?? ref.url } : {}),
      ...(previous.path || ref.path ? { path: previous.path ?? ref.path } : {}),
      ...(previous.chars !== undefined || ref.chars !== undefined
        ? { chars: Math.max(previous.chars ?? 0, ref.chars ?? 0) }
        : {})
    };
  };

  for (const step of steps) {
    if (!step || typeof step !== 'object' || !stepSucceeded(step)) continue;
    const data = stepData(step);
    const args = asRecord(step.args);
    if (
      step.name === 'files.write' ||
      step.name === 'files.patch' ||
      step.name === 'files.move' ||
      step.name === 'files.create' ||
      step.name === 'files.edit'
    ) {
      const path = asString(data.path) || asString(args.path);
      if (!path) continue;
      const fileChars = asNumber(data.totalChars) ?? asNumber(data.chars);
      const articleId = asString(data.articleId);
      const url = safeLocalUrl(data.url) ?? (articleId ? readRoute(articleId) : undefined);
      add({
        kind: 'file',
        label: asString(data.articleTitle) || basename(path),
        path,
        ...(url ? { url } : {}),
        ...(articleId ? { articleId, id: articleId } : {}),
        ...(asString(data.spaceId) ? { spaceId: asString(data.spaceId) } : {}),
        ...(fileChars !== undefined ? { chars: fileChars } : {}),
        ...(asString(data.mode) ? { mode: asString(data.mode) } : {})
      });
    } else if (step.name === 'files.export_pdf') {
      if (data.staged === true) continue;
      const path = asString(data.path) || asString(args.path) || asString(args.outputPath);
      const articleId = asString(data.articleId);
      const url = safeLocalUrl(data.url) ?? (articleId ? readRoute(articleId) : undefined);
      add({
        kind: 'pdf',
        label: asString(data.title) || (path ? basename(path) : 'PDF'),
        ...(path ? { path } : {}),
        ...(url ? { url } : {}),
        ...(articleId ? { articleId, id: articleId } : {}),
        ...(asString(data.spaceId) ? { spaceId: asString(data.spaceId) } : {}),
        ...(asNumber(data.size) !== undefined ? { size: asNumber(data.size) } : {})
      });
    } else if (step.name === 'library.save_markdown' || step.name === 'library.import') {
      const id = asString(data.id);
      const url = safeLocalUrl(data.url) ?? (id ? readRoute(id) : undefined);
      add({
        kind: 'article',
        label: asString(data.title) || '资料',
        ...(id ? { id, articleId: id } : {}),
        ...(url ? { url } : {}),
        ...(asString(data.spaceId) ? { spaceId: asString(data.spaceId) } : {})
      });
    } else if (step.name === 'study.save') {
      const savedTo = asString(data.savedTo);
      const document = asRecord(data.document);
      const doc = savedTo === 'library' || Object.keys(document).length
        ? (Object.keys(document).length ? document : data)
        : undefined;
      if (doc) {
        const id = asString(doc.id);
        const url = safeLocalUrl(doc.url) ?? (id ? readRoute(id) : undefined);
        add({
          kind: 'article',
          label: asString(doc.title) || '资料',
          ...(id ? { id, articleId: id } : {}),
          ...(url ? { url } : {}),
          ...(asString(doc.spaceId) || asString(data.spaceId)
            ? { spaceId: asString(doc.spaceId) || asString(data.spaceId) }
            : {})
        });
      }
    } else if (step.name === 'notes.create' || step.name === 'notes.save_from_answer' || step.name === 'notes.save_web_excerpt') {
      const id = asString(data.id);
      if (!id) continue;
      add({
        kind: 'note',
        label: asString(data.title) || '学习笔记',
        id,
        url: noteRoute(id)
      });
    }
  }
  return refs;
}

function asFileTextEntries(input: ArtifactReviewInput['fileTexts']): Array<[string, string]> {
  if (!input) return [];
  const raw: Array<[string, string]> = [];
  if (input instanceof Map) {
    for (const [path, text] of input) {
      if (typeof path === 'string' && typeof text === 'string') raw.push([path, text]);
    }
  } else {
    for (const [path, text] of Object.entries(input)) {
      if (typeof path === 'string' && typeof text === 'string') raw.push([path, text]);
    }
  }
  return raw;
}

function stripForCount(text: string): string {
  return text.replace(/[\s\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\uFEFF]/g, '');
}

function countChars(text: string): number {
  return stripForCount(text).length;
}

function countChinese(text: string): number {
  return text.match(/[\u3400-\u4DBF\u4E00-\u9FFF]/g)?.length ?? 0;
}

function parseNumeral(raw: string): number | undefined {
  const token = raw.trim();
  if (!token) return undefined;
  if (/^\d+$/.test(token)) {
    const value = Number(token);
    return Number.isFinite(value) ? value : undefined;
  }
  if (!/^[零〇一二两三四五六七八九十百]+$/.test(token)) return undefined;
  const digits: Record<string, number> = {
    零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4,
    五: 5, 六: 6, 七: 7, 八: 8, 九: 9
  };
  let total = 0;
  let current = 0;
  for (const ch of token) {
    if (ch === '百') {
      total += (current || 1) * 100;
      current = 0;
    } else if (ch === '十') {
      total += (current || 1) * 10;
      current = 0;
    } else {
      current = digits[ch] ?? 0;
    }
  }
  total += current;
  return total > 0 ? total : undefined;
}

function normalizeNumeral(raw: string): string {
  const value = parseNumeral(raw);
  return value !== undefined ? String(value) : raw.replace(/\s+/g, '');
}

function normalizeHeadingText(text: string): string {
  return text.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function scanLines(text: string, visit: (line: string) => void) {
  let inFence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) visit(line);
  }
}

function countSections(text: string): number {
  const keys = new Set<string>();
  scanLines(text, (line) => {
    const md = /^\s{0,3}(#{1,6})(?:\s+|$)/.exec(line);
    let core = line;
    if (md) {
      core = line.replace(/^\s{0,3}#{1,6}\s*/, '').replace(/\s+#+\s*$/, '').trim();
      if (!core) return;
    } else {
      core = line.replace(/^\s*[-*]\s+/, '').trim();
      if (!core) return;
    }
    const cn = CN_HEADING.exec(core);
    if (cn) {
      keys.add(`cn:${cn[2]}:${normalizeNumeral(cn[1])}`);
      return;
    }
    if (md) keys.add(`md:${normalizeHeadingText(core)}`);
  });
  return keys.size;
}

function answerHeadingCore(line: string): string {
  return line
    .replace(/^\s{0,3}#{1,6}\s*/, '')
    .replace(/\*\*/g, '')
    .trim();
}

function isAnswerHeading(line: string): boolean {
  const core = answerHeadingCore(line);
  if (!core || core.length > 48) return false;
  const md = /^\s{0,3}#{1,6}\s+/.test(line);
  if (md) {
    return /^(?:[一二三四五六七八九十]+[、.．]\s*)?(?:【?\s*(?:参考)?答案\s*】?|参考答案|答案与解析|答案及解析|答案解析|解析与答案|参考答案与解析|详细解答|解析)\s*[:：]?$/.test(core)
      || /^(?:参考答案|答案解析|详细解答|解析如下)/.test(core);
  }
  if (/^【\s*(?:参考)?答案\s*】$/.test(core)) return true;
  return /^(?:[一二三四五六七八九十]+[、.．]\s*)?(?:参考答案|答案|答案与解析|答案及解析|答案解析|解析与答案|详细解答|解析)\s*[:：]?$/.test(core);
}

function isQuestionSectionHeading(line: string): boolean {
  const core = answerHeadingCore(line);
  if (!core) return false;
  const headingLike = /^\s{0,3}#{1,6}\s+/.test(line) || /^(?:[一二三四五六七八九十]+[、.．]|第\s*[零〇一二两三四五六七八九十百\d]+\s*部分)/.test(core);
  return headingLike && /(?:练习|习题|题目|试题|模拟题|选择题|填空题|判断题|计算题|解答题|简答题|综合题|应用题|证明题|真题|自测题)/.test(core);
}

function isStructuralHeading(line: string): boolean {
  const core = answerHeadingCore(line);
  if (/^\s{0,3}#{1,6}\s+/.test(line)) return true;
  return CN_HEADING.test(line.replace(/^\s*[-*]\s+/, '').trim()) || /^(?:[一二三四五六七八九十]+[、.．]|第\s*[零〇一二两三四五六七八九十百\d]+\s*部分)/.test(core);
}

function isQuestionLine(line: string): boolean {
  const mdHeading = /^\s{0,3}#{1,6}\s+/.test(line);
  const core = answerHeadingCore(line);
  if (/^(?:\*\*)?\s*第\s*[0-9零〇一二两三四五六七八九十百]+\s*题(?:\s|[：:.、．—-]|$)/.test(core)) return true;
  if (/^(?:\*\*)?\s*题目\s*\d{1,3}(?:\s|[：:.、．—-]|$)/.test(core)) return true;
  if (mdHeading) return false;
  if (/^\s{0,3}(?:\*\*)?\s*例\s*(?:题)?\s*\d{1,3}(?:\s*[.．、:：]|\s|$)/.test(line)) return true;
  if (/^\s{0,3}(?:\*\*)?\s*\d{1,3}\s*[.．、]\s*(?!\d)/.test(line)) return true;
  if (/^\s{0,3}(?:\*\*)?\s*[（(]\s*\d{1,3}\s*[）)]/.test(line)) return true;
  return false;
}

function analyzeStructure(text: string): { sections: number; questions: number; hasAnswers: boolean } {
  const sections = countSections(text);
  let questions = 0;
  let hasAnswers = false;
  let inAnswer = false;
  scanLines(text, (line) => {
    if (isAnswerHeading(line)) {
      hasAnswers = true;
      inAnswer = true;
      return;
    }
    if (isQuestionSectionHeading(line)) {
      inAnswer = false;
    } else if (isStructuralHeading(line)) {
      inAnswer = false;
    }
    if (ANSWER_MARKER.test(line)) hasAnswers = true;
    if (inAnswer) return;
    if (isQuestionLine(line)) questions++;
  });
  if (!hasAnswers && ANSWER_MARKER.test(text)) hasAnswers = true;
  return { sections, questions, hasAnswers };
}

function parseTargetQuestions(request: string): number | undefined {
  if (!request.trim()) return undefined;
  const text = request.normalize('NFKC');
  const untyped: number[] = [];
  const typed: number[] = [];

  const withTypeOrBare = new RegExp(`(${NUM_TOKEN})\\s*(?:(?:道|个)\\s*)?(${QUESTION_TYPES})?\\s*题(?:目)?`, 'g');
  for (const match of text.matchAll(withTypeOrBare)) {
    const start = match.index ?? 0;
    if (/[第这那每某]\s*$/.test(text.slice(Math.max(0, start - 4), start))) continue;
    const value = parseNumeral(match[1] ?? '');
    if (value === undefined) continue;
    if (match[2]) typed.push(value);
    else untyped.push(value);
  }

  const typedAfter = new RegExp(`(${QUESTION_TYPES})\\s*(?:共|有)?\\s*(${NUM_TOKEN})\\s*(?:道|个)`, 'g');
  for (const match of text.matchAll(typedAfter)) {
    const value = parseNumeral(match[2] ?? '');
    if (value !== undefined) typed.push(value);
  }

  const bareDao = new RegExp(`(${NUM_TOKEN})\\s*道`, 'g');
  for (const match of text.matchAll(bareDao)) {
    const start = match.index ?? 0;
    if (/[第这那每某]\s*$/.test(text.slice(Math.max(0, start - 4), start))) continue;
    const after = text.slice(start + match[0].length);
    if (new RegExp(`^\\s*(?:${QUESTION_TYPES})?\\s*题`).test(after)) continue;
    const value = parseNumeral(match[1] ?? '');
    if (value !== undefined) untyped.push(value);
  }

  if (untyped.length) return Math.max(...untyped);
  if (typed.length) return typed.reduce((sum, value) => sum + value, 0);
  return undefined;
}

function parseTargetChapters(request: string): number | undefined {
  if (!request.trim()) return undefined;
  const text = request.normalize('NFKC');
  const values: number[] = [];
  const pattern = new RegExp(`(${NUM_TOKEN})\\s*(?:个)?\\s*(?:章|讲|部分|单元|篇)`, 'g');
  for (const match of text.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (/[第这那每某]\s*$/.test(text.slice(Math.max(0, start - 4), start))) continue;
    const value = parseNumeral(match[1] ?? '');
    if (value !== undefined) values.push(value);
  }
  return values.length ? Math.max(...values) : undefined;
}

export function analyzeArtifactOutput(input: ArtifactReviewInput): ArtifactReview {
  const safeInput = (input ?? {}) as ArtifactReviewInput;
  const request = typeof safeInput.request === 'string' ? safeInput.request : '';
  const reply = typeof safeInput.reply === 'string' ? safeInput.reply : '';
  const steps = Array.isArray(safeInput.steps) ? safeInput.steps : [];
  const model = typeof safeInput.model === 'string' ? safeInput.model : '';

  const required = isArtifactRequest(request) && !PURE_SAVE_ACTION.test(request);

  const fileMap = collectWrittenFileTexts(steps);
  const directFiles = asFileTextEntries(safeInput.fileTexts);
  for (const [path, text] of directFiles) {
    fileMap.set(normalizePathKey(path), text);
  }

  const uniqueFiles: Array<{ path: string; text: string; norm: string }> = [];
  const seenFileNorms = new Set<string>();
  for (const [path, text] of fileMap) {
    if (typeof text !== 'string') continue;
    const norm = stripForCount(text);
    if (norm && seenFileNorms.has(norm)) continue;
    if (norm) seenFileNorms.add(norm);
    uniqueFiles.push({ path, text, norm });
  }

  const replyText = reply;
  const replyNorm = stripForCount(replyText);
  const MIN_DEDUP_CHARS = 12;
  let includeReply = replyText.trim().length > 0;
  const skippedFileNorms = new Set<string>();
  if (includeReply && replyNorm.length >= MIN_DEDUP_CHARS) {
    for (const file of uniqueFiles) {
      if (file.norm.length >= MIN_DEDUP_CHARS && replyNorm.includes(file.norm)) skippedFileNorms.add(file.norm);
    }
    const replyContainedInFile = uniqueFiles.some(
      (file) => !skippedFileNorms.has(file.norm) && file.norm.length >= MIN_DEDUP_CHARS && file.norm.includes(replyNorm)
    );
    if (replyContainedInFile) includeReply = false;
  }

  const visibleReply = plainForMetrics(replyText);
  const visibleFiles = uniqueFiles.map((file) => plainForMetrics(file.text));
  const replyChars = countChars(visibleReply);
  const fileChars = visibleFiles.reduce((sum, text) => sum + countChars(text), 0);
  const visibleSources: string[] = [];
  if (includeReply && replyText.trim()) visibleSources.push(visibleReply);
  for (let index = 0; index < uniqueFiles.length; index++) {
    const file = uniqueFiles[index];
    if (skippedFileNorms.has(file.norm)) continue;
    if (file.text.trim()) visibleSources.push(visibleFiles[index]);
  }
  const analysisText = visibleSources.join('\n');
  const chars = countChars(analysisText);
  const chineseChars = countChinese(analysisText);
  const structure = analyzeStructure(analysisText);

  const files = extractFileRefs(steps);

  const targetQuestions = parseTargetQuestions(request);
  const targetChapters = parseTargetChapters(request);
  const targetChars = parseTargetChars(request);
  const answersRequested = REQUIRES_ANSWER.test(request);
  const answerExpected = answersRequested || QUESTION_TASK_HINT.test(request);
  const missingQuestions =
    targetQuestions !== undefined && structure.questions < targetQuestions
      ? targetQuestions - structure.questions
      : 0;
  const missingChapters =
    targetChapters !== undefined && structure.sections < targetChapters
      ? targetChapters - structure.sections
      : 0;
  const missingAnswers = answerExpected && !structure.hasAnswers;
  const missingChars =
    targetChars !== undefined && chars < Math.ceil(targetChars * 0.75) ? targetChars - chars : 0;
  const omissions = countOmissions(analysisText);
  const dialogueResidue = required ? countDialogueResidue(analysisText) : 0;

  const missingHints: string[] = [];
  if (missingQuestions > 0) missingHints.push(`缺 ${missingQuestions} 题`);
  if (missingChapters > 0) missingHints.push(`缺 ${missingChapters} 章`);
  if (missingAnswers) missingHints.push('未检测到答案/解析');
  if (targetChars !== undefined && missingChars > 0) {
    missingHints.push(`字数不足（目标 ${targetChars} 字，当前 ${chars} 字）`);
  }
  if (omissions > 0) missingHints.push(`疑似省略 ${omissions} 处`);
  if (dialogueResidue > 0) missingHints.push(`疑似对话残留 ${dialogueResidue} 处（文档需独立可读）`);

  return {
    required,
    chars,
    chineseChars,
    replyChars,
    fileChars,
    sections: structure.sections,
    questions: structure.questions,
    hasAnswers: structure.hasAnswers,
    missingChars,
    omissions,
    dialogueResidue,
    files,
    targets: {
      ...(targetQuestions !== undefined ? { questions: targetQuestions } : {}),
      ...(targetChapters !== undefined ? { chapters: targetChapters } : {}),
      ...(targetChars !== undefined ? { chars: targetChars } : {}),
      answers: answerExpected
    },
    missing: {
      questions: missingQuestions,
      chapters: missingChapters,
      answers: missingAnswers
    },
    missingHints,
    flashModel: isFlashModel(model)
  };
}

export function artifactContinuePrompt(review?: Pick<ArtifactReview, 'missingHints'> | null): string {
  const hints = review?.missingHints?.length ? `\n当前验收：${review.missingHints.join('、')}。` : '';
  return `${ARTIFACT_CONTINUE_PROMPT}${hints}`;
}