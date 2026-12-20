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
  return ['tts-std-female', 'tts-std-male', 'tts-std-gb-female'].map((pack) => ({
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
    () =>
      ({
        stop: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        get playing() {
          return true;
        }
      }) as unknown as ReadAloudController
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

describe('ReaderView voice-pack hint', () => {
  it('reads aloud immediately, shows the gentle hint, and remembers dismissal', async () => {
    await mountSample();
    readButton().click();
    flushSync();
    expect(mocks.readAloud).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain('正在朗读');

    await vi.waitFor(() =>
      expect(document.querySelector('.tts-pack-prompt')).not.toBeNull()
    );
    const prompt = document.querySelector<HTMLElement>('.tts-pack-prompt')!;
    expect(prompt.textContent).toContain('当前使用系统语音，下载离线英语语音包后发音更清晰');
    expect(prompt.querySelector<HTMLAnchorElement>('.tts-prompt-link')?.getAttribute('href')).toBe(
      '#/settings?tab=reading'
    );
    expect(prompt.querySelector<HTMLButtonElement>('.tts-prompt-close')).not.toBeNull();

    prompt.querySelector<HTMLButtonElement>('.tts-prompt-close')!.click();
    flushSync();
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();
    expect(localStorage.getItem('lo.tts.packPromptDismissed')).toBe('1');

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
});
