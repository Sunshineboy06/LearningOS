import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import VoiceSettingsCard from './VoiceSettingsCard.svelte';

type Status = {
  pack: string;
  state: string;
  modelId: string;
  sizeBytes: number;
  installedBytes?: number;
  error?: string;
};

const api = vi.hoisted(() => ({
  BUNDLED_PIPER_VOICE_AVAILABLE: false,
  BUNDLED_PIPER_FEMALE_VOICE_AVAILABLE: true,
  KOKORO_US_FEMALE_VOICE_ID: 'kokoro:af-heart',
  KOKORO_GB_FEMALE_VOICE_ID: 'kokoro:bf-emma',
  KOKORO_GB_MALE_VOICE_ID: 'kokoro:bm-fable',
  PIPER_FEMALE_VOICE_ID: 'piper:female',
  PIPER_MALE_VOICE_ID: 'piper:male',
  getVoiceId: vi.fn<() => string | null>(),
  setVoiceId: vi.fn(),
  speakWord: vi.fn(),
  stopSpeaking: vi.fn(),
  ttsSupported: vi.fn(() => true),
  listVoices: vi.fn(),
  playVoicePreview: vi.fn(),
  installLocalModel: vi.fn(),
  removeLocalModel: vi.fn(async (_pack: string) => {}),
  listLocalModels: vi.fn(),
  onLocalModelsChanged: vi.fn(() => () => {}),
  isDesktopShell: vi.fn(() => true)
}));
vi.mock('../../lib', () => api);

const NATURAL_SIZE = 93_931_490;
const modelIds: Record<string, string> = {
  embedding: 'Xenova/multilingual-e5-small',
  'asr-base': 'Xenova/whisper-base',
  'asr-small': 'Xenova/whisper-small',
  'pronunciation-en': 'learningos-release/pronunciation-en-v1',
  'tts-std-female': 'learningos-release/tts-en-ljspeech-medium-v1',
  'tts-std-male': 'learningos-release/tts-en-joe-medium-v1',
  'tts-natural': 'onnx-community/Kokoro-82M-v1.0-ONNX'
};
const packSizes: Record<string, number> = {
  embedding: 118e6,
  'asr-base': 80e6,
  'asr-small': 250e6,
  'pronunciation-en': 76e6,
  'tts-std-female': 63.5e6,
  'tts-std-male': 63.2e6,
  'tts-natural': NATURAL_SIZE
};
const VOICE_PACKS = ['tts-std-female', 'tts-std-male', 'tts-natural'];

let savedVoice: string | null = null;
let packStates: Record<string, string> = {};

function makePacks(desktop = true): Status[] {
  return Object.keys(modelIds).map((pack) => ({
    pack,
    state: desktop ? (packStates[pack] ?? 'not-installed') : VOICE_PACKS.includes(pack) ? 'unsupported' : 'not-installed',
    modelId: modelIds[pack],
    sizeBytes: packSizes[pack],
    ...(packStates[pack] === 'installed' ? { installedBytes: packSizes[pack] } : {}),
    ...(desktop ? {} : { error: '请在桌面版安装该功能包' })
  }));
}

let app: ReturnType<typeof mount> | null = null;
const body = () => document.body.textContent ?? '';
const rows = () => Array.from(document.querySelectorAll<HTMLElement>('li.voice-row'));
const rowFor = (title: string) => {
  const row = rows().find((node) => node.textContent?.includes(title));
  if (!row) throw new Error(`找不到语音行：${title}`);
  return row;
};
const rowButton = (row: Element, label: string) => {
  const node = Array.from(row.querySelectorAll('button')).find((b) => b.textContent?.includes(label));
  if (!node) throw new Error(`找不到按钮：${label}`);
  return node as HTMLButtonElement;
};
const hasButton = (row: Element, label: string) =>
  Array.from(row.querySelectorAll('button')).some((b) => b.textContent?.includes(label));
const naturalPackAction = (label: string) => {
  const node = Array.from(document.querySelectorAll<HTMLButtonElement>('.natural-pack button')).find((b) =>
    b.textContent?.includes(label)
  );
  if (!node) throw new Error(`找不到自然语音包按钮：${label}`);
  return node;
};

async function render(options: { desktop?: boolean; bundledMale?: boolean } = {}) {
  const desktop = options.desktop ?? true;
  api.isDesktopShell.mockReturnValue(desktop);
  api.BUNDLED_PIPER_VOICE_AVAILABLE = Boolean(options.bundledMale);
  api.listLocalModels.mockImplementation(async () => makePacks(desktop));
  app = mount(VoiceSettingsCard, { target: document.body });
  flushSync();
  await vi.waitFor(() => expect(rows()).toHaveLength(5));
  if (desktop) {
    await vi.waitFor(() => {
      const buttons = rows().flatMap((row) => Array.from(row.querySelectorAll('button')));
      expect(buttons.every((button) => !button.disabled)).toBe(true);
    });
  }
  return desktop;
}

beforeEach(() => {
  vi.clearAllMocks();
  savedVoice = null;
  packStates = {};
  api.BUNDLED_PIPER_VOICE_AVAILABLE = false;
  api.BUNDLED_PIPER_FEMALE_VOICE_AVAILABLE = true;
  api.isDesktopShell.mockReturnValue(true);
  api.getVoiceId.mockImplementation(() => savedVoice);
  api.setVoiceId.mockImplementation((id: string | null) => {
    savedVoice = id;
  });
  api.ttsSupported.mockReturnValue(true);
  api.listVoices.mockResolvedValue([
    { id: 'sys-en-us', name: 'Microsoft Zira', lang: 'en-US', natural: false }
  ]);
  api.onLocalModelsChanged.mockReturnValue(() => {});
  api.removeLocalModel.mockImplementation(async (pack: string) => {
    packStates[pack] = 'not-installed';
  });
  api.listLocalModels.mockResolvedValue(makePacks(true));
  api.playVoicePreview.mockResolvedValue('ended');
});

afterEach(async () => {
  if (app) await unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('VoiceSettingsCard', () => {
  it('renders fast and natural voices with student-friendly copy and collapsed technical details', async () => {
    await render();

    const text = body();
    expect(text).toContain('极速语音');
    expect(text).toContain('自然语音 · Kokoro');
    expect(text).toContain('美式女声');
    expect(text).toContain('美式男声');
    expect(text).toContain('美式女声 · Heart');
    expect(text).toContain('英式女声 · Emma');
    expect(text).toContain('英式男声 · Fable');
    expect(text).toContain('推荐 · 极速');
    expect(text).toContain('清晰流畅，适合日常朗读与背单词（已内置，约 64 MB）');
    expect(text).toContain('沉稳自然，适合偏好男声或长文听读（约 63 MB）');
    expect(text).toContain('标准英式发音，适合四六级与雅思听力；合成较慢，首次需等几秒（共享包约 90 MB）');
    expect(text).toContain('下载自然语音包（约 90 MB）');

    for (const row of rows()) {
      const desc = row.querySelector('.voice-desc')?.textContent ?? '';
      expect(desc).not.toContain('LJSpeech');
      expect(desc).not.toContain('Joe Medium');
      expect(desc).not.toContain('Kokoro');
      expect(desc).not.toContain('22 kHz');
      expect(desc).not.toContain('CC0');
      const detail = row.querySelector('details.voice-detail') as HTMLDetailsElement;
      expect(detail.open).toBe(false);
      expect(hasButton(row, '试听')).toBe(true);
    }
    expect(rowFor('美式女声').querySelector('details')?.textContent).toContain('LJSpeech Medium');
    expect(rowFor('美式男声').querySelector('details')?.textContent).toContain('CC0');
    expect(rowFor('英式女声 · Emma').querySelector('details')?.textContent).toContain('Apache 2.0');
    // LJSpeech is bundled and cannot be deleted; Joe still offers a download in the release build.
    expect(hasButton(rowFor('美式女声'), '下载')).toBe(false);
    expect(hasButton(rowFor('美式女声'), '删除')).toBe(false);
    expect(hasButton(rowFor('美式男声'), '下载')).toBe(true);
  });

  it('previews without installing or starting Piper, and switching rows stops the previous preview', async () => {
    const resolvers: Array<(result: 'ended' | 'stopped' | 'error') => void> = [];
    api.playVoicePreview.mockImplementation(
      () => new Promise<'ended' | 'stopped' | 'error'>((resolve) => resolvers.push(resolve))
    );
    await render();

    const female = rowFor('美式女声');
    rowButton(female, '试听').click();
    flushSync();
    expect(api.playVoicePreview).toHaveBeenCalledWith('piper:female');
    expect(hasButton(female, '停止')).toBe(true);

    const emma = rowFor('英式女声 · Emma');
    rowButton(emma, '试听').click();
    flushSync();
    expect(api.playVoicePreview).toHaveBeenLastCalledWith('kokoro:bf-emma');
    expect(hasButton(emma, '停止')).toBe(true);
    expect(hasButton(female, '试听')).toBe(true);

    // The interrupted first preview resolves late and must not disturb the active one.
    resolvers[0]('stopped');
    await Promise.resolve();
    flushSync();
    expect(hasButton(emma, '停止')).toBe(true);

    rowButton(emma, '停止').click();
    flushSync();
    expect(api.stopSpeaking).toHaveBeenCalledTimes(1);
    expect(hasButton(emma, '试听')).toBe(true);
    expect(api.installLocalModel).not.toHaveBeenCalled();
  });

  it('shows shared natural-pack download progress and cancels in place', async () => {
    let signal: AbortSignal | undefined;
    api.installLocalModel.mockImplementation(
      (pack: string, opts: { signal: AbortSignal; onProgress: (p: { pack: string; loadedBytes: number; totalBytes: number }) => void }) => {
        signal = opts.signal;
        opts.onProgress({ pack, loadedBytes: 45e6, totalBytes: NATURAL_SIZE });
        return new Promise((_resolve, reject) =>
          opts.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        );
      }
    );
    await render();

    naturalPackAction('下载自然语音包').click();
    flushSync();
    await vi.waitFor(() => expect(body()).toContain('45 MB / 94 MB · 48%'));
    expect(api.installLocalModel).toHaveBeenCalledWith('tts-natural', expect.anything());
    expect(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('48');

    naturalPackAction('取消下载').click();
    flushSync();
    expect(signal?.aborted).toBe(true);
    await vi.waitFor(() => expect(body()).not.toContain('45 MB / 94 MB'));
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it('installs the natural pack once, then switches between its three voices and LJSpeech', async () => {
    api.installLocalModel.mockImplementation(async (pack: string) => {
      packStates[pack] = 'installed';
    });
    await render();
    expect(savedVoice).toBe('piper:female');
    expect(rowFor('美式女声').textContent).toContain('使用中');

    naturalPackAction('下载自然语音包').click();
    await vi.waitFor(() => expect(body()).toContain('自然语音包已安装 · 约 90 MB · 含 3 个音色'));
    expect(api.installLocalModel).toHaveBeenCalledWith('tts-natural', expect.anything());
    // Installing while another voice is selected does not take over silently.
    expect(rowFor('美式女声').textContent).toContain('使用中');

    const emma = rowFor('英式女声 · Emma');
    expect(hasButton(emma, '使用')).toBe(true);
    rowButton(emma, '使用').click();
    flushSync();
    expect(api.setVoiceId).toHaveBeenCalledWith('kokoro:bf-emma');
    expect(rowFor('英式女声 · Emma').textContent).toContain('使用中');
    expect(rowFor('美式女声').textContent).not.toContain('使用中');

    rowButton(rowFor('美式男声'), '下载').click();
    await vi.waitFor(() => expect(hasButton(rowFor('美式男声'), '使用')).toBe(true));
    rowButton(rowFor('美式男声'), '使用').click();
    flushSync();
    expect(api.setVoiceId).toHaveBeenCalledWith('piper:male');
  });

  it('falls back to the bundled voice on natural-pack delete and confirms before removing', async () => {
    savedVoice = 'kokoro:bf-emma';
    packStates = { 'tts-natural': 'installed' };
    await render();
    expect(rowFor('英式女声 · Emma').textContent).toContain('使用中');

    naturalPackAction('删除语音包').click();
    flushSync();
    expect(api.removeLocalModel).not.toHaveBeenCalled();
    expect(naturalPackAction('确认删除')).toBeTruthy();
    expect(naturalPackAction('不删了')).toBeTruthy();
    naturalPackAction('确认删除').click();
    await vi.waitFor(() => expect(api.removeLocalModel).toHaveBeenCalledWith('tts-natural'));
    await vi.waitFor(() => expect(api.setVoiceId).toHaveBeenCalledWith('piper:female'));
    await vi.waitFor(() => expect(rowFor('美式女声').textContent).toContain('使用中'));
  });

  it('keeps preview in browsers while showing a gentle desktop-only download note', async () => {
    await render({ desktop: false });
    const text = body();
    expect(text.match(/下载离线语音包请使用桌面版；当前可直接使用下方系统语音/g)?.length).toBe(1);
    expect(text).toContain('下载自然语音包请使用桌面版');
    for (const row of rows()) {
      expect(hasButton(row, '试听')).toBe(true);
      expect(hasButton(row, '下载')).toBe(false);
      expect(hasButton(row, '取消')).toBe(false);
    }
    expect(document.querySelector('.natural-pack button')).toBeNull();
    rowButton(rowFor('美式男声'), '试听').click();
    flushSync();
    expect(api.playVoicePreview).toHaveBeenCalledWith('piper:male');
    rowButton(rowFor('美式女声 · Heart'), '试听').click();
    flushSync();
    expect(api.playVoicePreview).toHaveBeenLastCalledWith('kokoro:af-heart');
  });

  it('offers the system voice select and preview via speakWord', async () => {
    await render();
    const select = document.querySelector<HTMLSelectElement>('#system-voice-select');
    expect(select).not.toBeNull();
    await vi.waitFor(() => expect(select?.options.length ?? 0).toBeGreaterThan(0));
    const systemPreview = document.querySelector<HTMLButtonElement>('.system-voice .btn-accent');
    expect(systemPreview).not.toBeNull();
    select!.value = 'sys-en-us';
    select!.dispatchEvent(new Event('change', { bubbles: true }));
    expect(api.setVoiceId).toHaveBeenCalledWith('sys-en-us');
    flushSync();
    expect(systemPreview!.disabled).toBe(false);

    systemPreview!.click();
    expect(api.speakWord).toHaveBeenCalledWith('Reading makes a full person.');
  });

  it('disables the system-voice preview while an offline voice is active and no specific system voice is chosen', async () => {
    savedVoice = 'piper:female';
    await render();

    const select = document.querySelector<HTMLSelectElement>('#system-voice-select');
    const systemPreview = document.querySelector<HTMLButtonElement>('.system-voice .btn-accent');
    expect(systemPreview).not.toBeNull();
    expect(systemPreview!.disabled).toBe(true);
    expect(systemPreview!.title).toContain('请先选择一个具体系统语音');
    expect(body()).toContain('当前正在使用离线语音；想试听系统语音，请先在上方选择一个具体系统语音。');
    systemPreview!.click();
    expect(api.speakWord).not.toHaveBeenCalled();

    await vi.waitFor(() => expect(select?.options.length ?? 0).toBeGreaterThan(0));
    select!.value = 'sys-en-us';
    select!.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(systemPreview!.disabled).toBe(false);
    expect(body()).not.toContain('当前正在使用离线语音；想试听系统语音，请先在上方选择一个具体系统语音。');
    systemPreview!.click();
    expect(api.speakWord).toHaveBeenCalledWith('Reading makes a full person.');
  });
});