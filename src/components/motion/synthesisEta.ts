import { getVoiceId } from '../../lib';

const KOKORO_FIRST_CHUNK_CHARS = 280;
const START_BUFFER_TARGET_CHARS = 180;

/**
 * Approximate the text that must be synthesized before playback starts: the first chunk is up to
 * 280 characters, and a short opening block keeps buffering until roughly 180 characters have
 * accumulated (matching the readAloud start buffer).
 */
export function pendingSummaryText(texts: readonly string[]): string {
  let summary = '';
  for (const raw of texts) {
    const text = raw.trim();
    if (!text) continue;
    if (summary) summary += ' ';
    summary += text.slice(0, KOKORO_FIRST_CHUNK_CHARS);
    if (summary.length >= START_BUFFER_TARGET_CHARS) break;
  }
  return summary;
}

/**
 * Rough wait-time estimate for the first synthesized chunk. Kokoro is the only voice that takes
 * several seconds; Piper's estimate stays around one second.
 */
export function estimateSynthesisSeconds(text: string, rate = 1): number {
  const chars = Math.max(1, text.trim().length);
  const speed = Number.isFinite(rate) && rate > 0 ? Math.max(0.5, Math.min(2, rate)) : 1;
  if ((getVoiceId() ?? '').startsWith('kokoro:')) {
    // English speech is about 12 characters per second; Kokoro runs roughly 0.65× real time
    // plus model/phonemizer startup.
    return 1.2 + (chars / (12 * speed)) * 0.65;
  }
  return Math.max(1, 0.5 + chars / 2000);
}