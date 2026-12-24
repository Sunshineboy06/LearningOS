import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import SynthesisWait from './SynthesisWait.svelte';
import { estimateSynthesisSeconds, pendingSummaryText } from './synthesisEta';

let app: ReturnType<typeof mount> | null = null;

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('SynthesisWait', () => {
  it('shows a countdown for Kokoro voices', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T00:00:00Z'));
    localStorage.setItem('lo.voice', 'kokoro:bf-emma');
    expect(estimateSynthesisSeconds('a'.repeat(120), 1)).toBeCloseTo(7.7, 5);

    app = mount(SynthesisWait, { target: document.body, props: { text: 'a'.repeat(120) } });
    flushSync();
    expect(document.body.textContent).toContain('正在合成语音，预计剩余约 8 秒…');

    vi.advanceTimersByTime(2000);
    flushSync();
    expect(document.body.textContent).toContain('正在合成语音，预计剩余约 6 秒…');
  });

  it('keeps the estimate around one second for Piper voices', () => {
    localStorage.setItem('lo.voice', 'piper:female');
    expect(estimateSynthesisSeconds('a short sentence', 1)).toBe(1);
    expect(estimateSynthesisSeconds('a'.repeat(120), 2)).toBe(1);
  });

  it('summarizes a short opening block together with the next block for the estimate', () => {
    expect(pendingSummaryText(['Short title', 'A much longer first paragraph for reading.'])).toBe(
      'Short title A much longer first paragraph for reading.'
    );
    const summary = pendingSummaryText(['x'.repeat(200), 'y'.repeat(200)]);
    expect(summary).toHaveLength(200);
  });
});