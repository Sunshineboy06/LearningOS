import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { EnglishCoachMaterial, LocalModelStatus, ReadAloudController } from '../../../lib';

const api = vi.hoisted(() => ({
  readAloud: vi.fn(),
  stopSpeaking: vi.fn(),
  BUNDLED_PIPER_VOICE_AVAILABLE: false,
  PIPER_FEMALE_VOICE_ID: 'piper:female',
  PIPER_MALE_VOICE_ID: 'piper:male',
  PIPER_GB_FEMALE_VOICE_ID: 'piper:gb-female',
  getVoiceId: vi.fn<() => string | null>(() => null),
  isDesktopShell: vi.fn(() => true),
  listLocalModels: vi.fn()
}));
vi.mock('../../../lib', () => api);

import CoachListeningWorkbench from './CoachListeningWorkbench.svelte';

const material: EnglishCoachMaterial = {
  id: 'material-1',
  sessionId: 'session-1',
  title: 'A Study Habit',
  sourceType: 'text',
  blocks: [
    { type: 'p', text: 'First paragraph for listening.' },
    { type: 'p', text: 'Second paragraph for listening.' }
  ],
  createdAt: 1
};

function packs(installed: string[] = []): LocalModelStatus[] {
  return ['tts-std-female', 'tts-std-male', 'tts-std-gb-female'].map((pack) => ({
    pack,
    state: installed.includes(pack) ? 'installed' : 'not-installed',
    modelId: `learningos-release/${pack}`,
    sizeBytes: 63e6
  })) as LocalModelStatus[];
}

let app: ReturnType<typeof mount> | null = null;

function button(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
    node.textContent?.includes(label)
  );
  if (!found) throw new Error(`找不到按钮：${label}`);
  return found;
}

function text(): string {
  return document.body.textContent ?? '';
}

function mountView() {
  document.body.innerHTML = '';
  app = mount(CoachListeningWorkbench, { target: document.body, props: { material } });
  flushSync();
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.BUNDLED_PIPER_VOICE_AVAILABLE = false;
  api.isDesktopShell.mockReturnValue(true);
  api.getVoiceId.mockReturnValue(null);
  api.listLocalModels.mockResolvedValue(packs());
  api.readAloud.mockImplementation(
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
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('CoachListeningWorkbench voice-pack hint', () => {
  it('starts playback immediately and shows the gentle hint with a settings link', async () => {
    mountView();
    button('播放整段').click();
    flushSync();
    expect(api.readAloud).toHaveBeenCalledTimes(1);
    expect(text()).toContain('正在播放第 1 段…');

    await vi.waitFor(() =>
      expect(text()).toContain('当前使用系统语音，下载离线英语语音包后发音更清晰')
    );
    const prompt = document.querySelector<HTMLElement>('.tts-pack-prompt');
    expect(prompt).not.toBeNull();
    expect(prompt!.querySelector<HTMLAnchorElement>('.tts-prompt-link')?.getAttribute('href')).toBe(
      '#/settings?tab=reading'
    );
    expect(prompt!.querySelector<HTMLButtonElement>('.tts-prompt-close')).not.toBeNull();
  });

  it('remembers dismissal across remounts and never blocks playback', async () => {
    mountView();
    button('播放整段').click();
    await vi.waitFor(() => expect(document.querySelector('.tts-pack-prompt')).not.toBeNull());
    document.querySelector<HTMLButtonElement>('.tts-prompt-close')!.click();
    flushSync();
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();
    expect(localStorage.getItem('lo.tts.packPromptDismissed')).toBe('1');

    if (app) unmount(app);
    api.readAloud.mockClear();
    mountView();
    button('播放整段').click();
    flushSync();
    expect(api.readAloud).toHaveBeenCalledTimes(1);
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();
  });

  it('stays quiet once an offline voice pack is installed or a system voice is chosen', async () => {
    api.listLocalModels.mockResolvedValue(packs(['tts-std-gb-female']));
    mountView();
    button('播放整段').click();
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();

    if (app) unmount(app);
    api.listLocalModels.mockResolvedValue(packs());
    api.getVoiceId.mockReturnValue('sys-en-us');
    mountView();
    button('播放整段').click();
    await Promise.resolve();
    await Promise.resolve();
    flushSync();
    expect(document.querySelector('.tts-pack-prompt')).toBeNull();
  });
});
