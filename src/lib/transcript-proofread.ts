import { complete, getAiSettings, type AiMessage } from './ai';
import { db } from './db';
import { lessonsChanged, trashChanged } from './events';
import { courseTerms } from './local/course-terms';
import { active, sha256Hex } from './study-utils';
import { DEFAULT_TRASH_RETENTION_DAYS } from './trash';
import { AiError, type LessonAsset, type ProofreadOptions } from './types';

const MAX_SEGMENT_CHARS = 1500;
const MAX_TOKENS = 4096;
const TIMESTAMP_HEAD = /^\[\d{1,3}:\d{2}(?::\d{2})?\]/;
const RATE_LIMIT_MESSAGE = 'AI 服务暂时限流，请稍后再试。';

const RULES = [
  '你是课堂录音转写稿的校对员。请严格按以下规则校对用户给出的转写稿：',
  '1. 只改正同音、近音造成的错别字，尤其是课程术语；',
  '2. 删除段落接缝处重复的半句；',
  '3. 补全明显漏掉的字；',
  '4. 不改写、不润色、不增删内容、不调整顺序；',
  '5. 保留每行开头的 [mm:ss] 时间标记与原有分行，行数不变；',
  '6. 只输出校对后的转写稿，不要输出解释、标题或代码块围栏。'
].join('\n');

interface TranscriptLine {
  index: number;
  raw: string;
  clean: string;
}

interface Segment {
  entries: TranscriptLine[];
  lines: string[];
}

const abortError = () => new DOMException('已取消校对', 'AbortError');

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === 'AbortError' || (error as { code?: unknown }).code === 'aborted';
}

function isRateLimit(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const { status, message } = error as { status?: unknown; message?: unknown };
  if (status === 429) return true;
  return typeof message === 'string' &&
    /(^|\D)429(\D|$)|限流|rate[\s_-]?limit|too many requests|请求太频繁/i.test(message);
}

function friendlyError(error: unknown): Error {
  if (error instanceof Error) {
    if (isRateLimit(error)) return new AiError('http', RATE_LIMIT_MESSAGE, 429);
    if (/[\u4e00-\u9fff]/.test(error.message)) return error;
  }
  return new Error('AI 校对失败，请稍后重试或检查 AI 服务设置。');
}

function stampOf(line: string): string {
  return /^\[[^\]]+\]/.exec(line)?.[0] ?? '';
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  let current = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    current[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
    }
    [previous, current] = [current, previous];
  }
  return previous[b.length];
}

// Strip code fences (and blank lines), then drop non-transcript explanation lines when the
// source segment is timestamped so a short preamble or trailing note does not force a fallback.
function cleanOutput(raw: string, timestamped: boolean): string[] {
  const lines: string[] = [];
  for (const rawLine of raw.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line || /^```/.test(line)) continue;
    lines.push(line);
  }
  return timestamped ? lines.filter((line) => TIMESTAMP_HEAD.test(line)) : lines;
}

function validateSegment(original: string[], candidate: string[]): string[] | undefined {
  if (candidate.length !== original.length) return undefined;
  for (let i = 0; i < original.length; i++) {
    const before = original[i];
    const after = candidate[i];
    if (stampOf(before) !== stampOf(after)) return undefined;
    if (after.length < before.length * 0.75 || after.length > before.length * 1.25) return undefined;
    if (editDistance(before, after) > before.length * 0.4) return undefined;
  }
  return candidate;
}

function splitSegments(entries: TranscriptLine[]): Segment[] {
  const segments: Segment[] = [];
  let current: TranscriptLine[] = [];
  let chars = 0;
  const flush = () => {
    segments.push({ entries: current, lines: current.map((entry) => entry.clean) });
    current = [];
    chars = 0;
  };
  for (const entry of entries) {
    const added = entry.clean.length + (current.length ? 1 : 0);
    if (current.length && chars + added > MAX_SEGMENT_CHARS) flush();
    chars += entry.clean.length + (current.length ? 1 : 0);
    current.push(entry);
  }
  if (current.length) flush();
  return segments;
}

function systemPrompt(terms: string[]): string {
  const termLine = terms.length
    ? `课程术语（供纠错参考）：${terms.join('、')}`
    : '课程术语：无';
  return RULES + '\n' + termLine;
}

async function save(asset: LessonAsset, text: string, signal?: AbortSignal): Promise<LessonAsset> {
  checkAborted(signal);
  const blob = new TextEncoder().encode(text).buffer;
  const sha256 = await sha256Hex(blob);
  const now = Date.now();
  const next: LessonAsset = {
    id: crypto.randomUUID(), kind: 'transcript', name: asset.name,
    lessonId: asset.lessonId, spaceId: asset.spaceId, mime: 'text/plain',
    size: blob.byteLength, sha256, text,
    sourceAssetId: asset.sourceAssetId, verified: false, processState: 'done',
    proofreadAt: now, createdAt: now, updatedAt: now
  };
  let stop: (() => void) | undefined;
  try {
    await db.transaction('rw', [db.lessons, db.objects, db.lessonAssets, db.trashItems], async (tx) => {
      if (signal?.aborted) throw abortError();
      stop = () => tx.abort();
      signal?.addEventListener('abort', stop, { once: true });
      const current = await db.lessonAssets.get(asset.id);
      if (!active(current) || current.kind !== 'transcript' || current.verified ||
          current.text !== asset.text || current.updatedAt !== asset.updatedAt) {
        throw new Error('转写稿在核对期间有变更，请重新校对。');
      }
      if (!active(await db.lessons.get(asset.lessonId))) throw new Error('课堂已删除，无法保存。');
      await db.lessonAssets.update(asset.id, { deletedAt: now, updatedAt: now });
      await db.trashItems.add({
        id: 'transcript:' + asset.id, entityType: 'lesson', entityId: asset.id,
        spaceId: asset.spaceId, title: asset.name, deletedAt: now,
        expiresAt: now + DEFAULT_TRASH_RETENTION_DAYS * 86400000
      });
      const refCount = await db.lessonAssets.where('sha256').equals(sha256).count() + 1;
      await db.objects.put({ sha256, blob, size: blob.byteLength, mime: next.mime, refCount });
      await db.lessonAssets.add(next);
      await db.lessons.update(asset.lessonId, { updatedAt: now });
    });
  } finally {
    if (stop) signal?.removeEventListener('abort', stop);
  }
  trashChanged.emit();
  lessonsChanged.emit();
  return next;
}

/**
 * Proofreads a local transcript with the user's configured AI (text only, never audio).
 * Saves the corrected text as a new transcript asset and moves the old one to the trash, so it
 * can be restored. Rejects without writing anything on cancellation, failure or when none of the
 * model output could be adopted.
 */
export async function proofreadTranscript(
  assetId: string,
  opts: ProofreadOptions = {}
): Promise<LessonAsset> {
  const { signal, onProgress } = opts;
  try {
    checkAborted(signal);
    const asset = await db.lessonAssets.get(assetId);
    if (!active(asset)) throw new Error('找不到这份转写稿，或它已被删除。');
    if (asset.kind !== 'transcript') throw new Error('仅支持校对转写素材。');
    if (asset.verified === true) throw new Error('已核对的转写不再校对，避免覆盖你的修改。');
    const settings = getAiSettings();
    if (!settings) throw new Error('请先在设置里配置 AI 服务。');
    const text = asset.text ?? '';
    if (!text.trim()) throw new Error('这份转写稿是空的，无法校对。');

    const terms = await courseTerms(asset.lessonId);
    checkAborted(signal);
    const rawLines = text.replace(/\r\n?/g, '\n').split('\n');
    const entries: TranscriptLine[] = [];
    rawLines.forEach((raw, index) => {
      const clean = raw.trim();
      if (clean) entries.push({ index, raw, clean });
    });
    const segments = splitSegments(entries);
    const outLines = [...rawLines];
    const system = systemPrompt(terms);
    const total = entries.length;
    let done = 0;
    let adopted = false;

    for (const segment of segments) {
      checkAborted(signal);
      const messages: AiMessage[] = [
        { role: 'system', content: system },
        { role: 'user', content: segment.lines.join('\n') }
      ];
      const output = await complete(settings, messages, MAX_TOKENS, signal, {
        feature: 'lesson',
        spaceId: asset.spaceId,
        temperature: 0
      });
      checkAborted(signal);
      const timestamped = segment.lines.every((line) => TIMESTAMP_HEAD.test(line));
      const accepted = validateSegment(segment.lines, cleanOutput(output, timestamped));
      if (accepted) {
        for (let i = 0; i < accepted.length; i++) {
          if (accepted[i] !== segment.lines[i]) {
            outLines[segment.entries[i].index] = accepted[i];
            adopted = true;
          }
        }
      }
      done += segment.lines.length;
      onProgress?.({ done, total });
    }

    checkAborted(signal);
    if (!adopted) throw new Error('AI 校对没有可采用的修改。');
    return await save(asset, outLines.join('\n'), signal);
  } catch (error) {
    if (signal?.aborted || isAbortError(error)) throw abortError();
    throw friendlyError(error);
  }
}
