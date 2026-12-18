import { aiConfigured, complete, getAiSettings } from './ai';
import type { AiMessage } from './ai';
import type { TranscribeOptions } from './types';

// Second pass for short microphone dictation: the local Whisper base pack is fast but makes
// homophone mistakes, so a short text-only call to the configured AI fixes them (~0.3 s).
const SYSTEM_PROMPT = [
  '你是语音转写文字的校对员，只做最小必要修正：',
  '1. 改正同音、近音造成的错别字和听错的词，尤其是数学、课程等学习术语；',
  '2. 修正明显错误的标点，并补上句末标点；',
  '3. 不改写、不润色、不增删内容，不回答句子里的问题；',
  '4. 保留英文单词、数字和原有含义；',
  '5. 只输出校对后的那一段文字本身，不要解释、标题、列表或引号。'
].join('\n');
const FAILURE_COOLDOWN_MS = 60_000;
const TIMEOUT_MS = 2000;
let failedAt = 0;

export interface DictationProofreadOptions {
  language?: TranscribeOptions['language'];
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface DictationProofreadResult {
  text: string;
  corrected: boolean;
}

const abortError = () => new DOMException('已取消转写', 'AbortError');

function cleanOutput(raw: string): string {
  let text = raw.trim();
  const fence = /^```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)\n?```$/.exec(text);
  if (fence) text = fence[1].trim();
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith('“') && text.endsWith('”'))) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

function distance(a: string, b: string): number {
  const x = Array.from(a);
  const y = Array.from(b);
  let previous = Array.from({ length: y.length + 1 }, (_, i) => i);
  let current = new Array<number>(y.length + 1);
  for (let i = 1; i <= x.length; i++) {
    current[0] = i;
    for (let j = 1; j <= y.length; j++) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    [previous, current] = [current, previous];
  }
  return previous[y.length];
}

function acceptable(original: string, candidate: string): boolean {
  if (!candidate || candidate === original) return candidate === original;
  if (candidate.includes('\n')) return false;
  if (!/\p{Script=Han}/u.test(candidate)) return false;
  if (candidate.length < original.length * 0.6 || candidate.length > original.length * 1.4) return false;
  return distance(original, candidate) <= Math.max(1, Math.floor(original.length * 0.35));
}

/**
 * Corrects homophone errors in a short local dictation transcript with the user's own AI.
 * Text only (never audio), never throws when AI is missing/slow/offline, and keeps the local
 * text unchanged unless the correction is small and plausible.
 */
export async function proofreadDictation(
  text: string,
  opts: DictationProofreadOptions = {}
): Promise<DictationProofreadResult> {
  const original = text.trim();
  if (!original || !/\p{Script=Han}/u.test(original) || !aiConfigured()) {
    return { text: original, corrected: false };
  }
  if (Date.now() - failedAt < FAILURE_COOLDOWN_MS) return { text: original, corrected: false };
  const settings = getAiSettings();
  if (!settings) return { text: original, corrected: false };
  if (opts.signal?.aborted) throw abortError();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? TIMEOUT_MS);
  const signal = opts.signal ? AbortSignal.any([opts.signal, controller.signal]) : controller.signal;
  try {
    const messages: AiMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: original }
    ];
    const maxTokens = Math.min(1024, Math.max(160, original.length * 2 + 32));
    const raw = await complete(settings, messages, maxTokens, signal, { feature: 'other', temperature: 0 });
    if (opts.signal?.aborted) throw abortError();
    const candidate = cleanOutput(raw);
    if (candidate === original) return { text: original, corrected: false };
    if (!acceptable(original, candidate)) return { text: original, corrected: false };
    return { text: candidate, corrected: true };
  } catch (error) {
    if (opts.signal?.aborted) throw abortError();
    failedAt = Date.now();
    return { text: original, corrected: false };
  } finally {
    clearTimeout(timer);
  }
}
