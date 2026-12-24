import { describe, expect, it } from 'vitest';
import { clearSpeechCache, getStoredSpeech, putStoredSpeech } from './speech-cache';

describe('speech cache', () => {
  it('keeps synthesized clips in IndexedDB after the memory cache is reset', async () => {
    const key = `kokoro:test|1|persisted-${Date.now()}-${Math.random()}`;
    await putStoredSpeech(key, { wav: new ArrayBuffer(12), duration: 1.25 });
    clearSpeechCache();
    const stored = await getStoredSpeech(key);
    expect(stored?.duration).toBe(1.25);
    expect(stored?.wav.byteLength).toBe(12);
  });
});
