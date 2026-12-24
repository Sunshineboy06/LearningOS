import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { ReadAloudController } from '../lib';

const mocks = vi.hoisted(() => ({
  readAloud: vi.fn(),
  BUNDLED_PIPER_VOICE_AVAILABLE: false,
  isDesktopShell: vi.fn(() => true),
  getVoiceId: vi.fn<() => string | null>(() => null),
  listLocalModels: vi.fn(),
  ttsSupported: vi.fn(() => true)
}));

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return { ...actual, ...mocks };
});

import { ensureSampleArticle, listArticles } from '../lib';
import ReaderView from './ReaderView.svelte';

type FakeEntry = { target: Element; isIntersecting: boolean; boundingClientRect: DOMRect };
const observers: FakeIntersectionObserver[] = [];

class FakeIntersectionObserver {
  callback: (entries: FakeEntry[], observer: FakeIntersectionObserver) => void;
  elements: Element[] = [];

  constructor(callback: (entries: FakeEntry[], observer: FakeIntersectionObserver) => void) {
    this.callback = callback;
    observers.push(this);
  }
  observe(element: Element) {
    this.elements.push(element);
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

function packList(): Array<{ pack: string; state: string; modelId: string; sizeBytes: number }> {
  return ['tts-std-female', 'tts-std-male', 'tts-natural'].map((pack) => ({
    pack,
    state: 'not-installed',
    modelId: `learningos-release/${pack}`,
    sizeBytes: 63e6
  }));
}

let app: ReturnType<typeof mount> | null = null;

beforeEach(() => {
  observers.length = 0;
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  localStorage.clear();
  mocks.readAloud.mockClear();
  mocks.readAloud.mockImplementation(
    (_blocks: unknown, _start: number, callbacks?: { onStart?: () => void }) => {
      callbacks?.onStart?.();
      return {
        stop: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        get playing() {
          return true;
        }
      } as unknown as ReadAloudController;
    }
  );
  mocks.BUNDLED_PIPER_VOICE_AVAILABLE = false;
  mocks.isDesktopShell.mockReturnValue(true);
  mocks.getVoiceId.mockReturnValue(null);
  mocks.listLocalModels.mockResolvedValue(packList());
  mocks.ttsSupported.mockReturnValue(true);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function mountSample() {
  await ensureSampleArticle();
  const list = await listArticles();
  const sample = list.find((item) => item.kind === 'sample');
  expect(sample).toBeDefined();
  document.body.innerHTML = '';
  observers.length = 0;
  app = mount(ReaderView, {
    target: document.body,
    props: {
      articleId: sample!.id,
      onBack: vi.fn(),
      onGoSettings: vi.fn()
    }
  });
  flushSync();
  await vi.waitFor(() => expect(document.querySelector('.article-title')).not.toBeNull(), {
    timeout: 8000
  });
}

function readButton(): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>('.dock-tts');
  if (!button) throw new Error('找不到朗读按钮');
  return button;
}

describe('ReaderView read-aloud start', () => {
  it('reads aloud immediately and does not show the obsolete voice-pack hint', async () => {
    await mountSample();
    readButton().click();
    flushSync();
    expect(mocks.readAloud).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain('正在朗读');

    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();

    if (app) unmount(app);
    app = null;
    mocks.readAloud.mockClear();
    await mountSample();
    readButton().click();
    flushSync();
    expect(mocks.readAloud).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();
  });

  it('shows a synthesis loading indicator until the first audio chunk starts', async () => {
    let started: (() => void) | undefined;
    mocks.readAloud.mockImplementationOnce(
      (_blocks: unknown, _start: number, callbacks: { onStart?: () => void }) => {
        started = callbacks?.onStart;
        return { stop: vi.fn(), pause: vi.fn(), resume: vi.fn(), playing: true } as unknown as ReadAloudController;
      }
    );
    await mountSample();
    readButton().click();
    flushSync();
    expect(document.body.textContent).toContain('正在合成语音，预计剩余约');
    expect(readButton().getAttribute('aria-label')).toContain('正在合成语音');

    started?.();
    flushSync();
    expect(document.body.textContent).toContain('正在朗读');
    expect(document.body.textContent).not.toContain('正在合成语音，预计剩余约');
  });
});
