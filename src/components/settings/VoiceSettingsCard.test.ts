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
  PIPER_FEMALE_VOICE_ID: 'piper:female',
  PIPER_MALE_VOICE_ID: 'piper:male',
  PIPER_GB_FEMALE_VOICE_ID: 'piper:gb-female',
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

const VOICE_PACKS = ['tts-std-female', 'tts-std-male', 'tts-std-gb-female'] as const;
const packSizes: Record<string, number> = {
  embedding: 118e6,
  'asr-base': 80e6,
  'asr-small': 250e6,
  'pronunciation-en': 76e6,
  'tts-std-female': 63.5e6,
  'tts-std-male': 63.2e6,
  'tts-std-gb-female': 63.4e6
};
const modelIds: Record<string, string> = {
  embedding: 'Xenova/multilingual-e5-small',
  'asr-base': 'Xenova/whisper-base',
  'asr-small': 'Xenova/whisper-small',
  'pronunciation-en': 'learningos-release/pronunciation-en-v1',
  'tts-std-female': 'learningos-release/tts-en-ljspeech-medium-v1',
  'tts-std-male': 'learningos-release/tts-en-joe-medium-v1',
  'tts-std-gb-female': 'learningos-release/tts-en-cori-medium-v1'
};

let savedVoice: string | null = null;
let packStates: Record<string, string> = {};

function makePacks(desktop = true): Status[] {
  return Object.keys(modelIds).map((pack) => ({
    pack,
    state: desktop ? (packStates[pack] ?? 'not-installed') : (VOICE_PACKS as readonly string[]).includes(pack) ? 'unsupported' : 'not-installed',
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

async function render(options: { desktop?: boolean; bundled?: boolean } = {}) {
  const desktop = options.desktop ?? true;
  api.isDesktopShell.mockReturnValue(desktop);
  api.BUNDLED_PIPER_VOICE_AVAILABLE = Boolean(options.bundled);
  api.listLocalModels.mockImplementation(async () => makePacks(desktop));
  app = mount(VoiceSettingsCard, { target: document.body });
  flushSync();
  await vi.waitFor(() => expect(rows()).toHaveLength(3));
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
  it('renders the three offline voices with student-friendly copy and collapsed technical details', async () => {
    await render();

    const text = body();
    expect(text).toContain('美式女声');
    expect(text).toContain('美式男声');
    expect(text).toContain('英式女声');
    expect(text).toContain('推荐');
    expect(text).toContain('英音');
    expect(text).toContain('清晰流畅，适合日常朗读与背单词（约 64 MB）');
    expect(text).toContain('沉稳自然，适合偏好男声或长文听读（约 63 MB）');
    expect(text).toContain('标准英式发音，适合四六级与雅思听力（约 63 MB）');

    for (const row of rows()) {
      const desc = row.querySelector('.voice-desc')?.textContent ?? '';
      expect(desc).not.toContain('LJSpeech');
      expect(desc).not.toContain('Joe Medium');
      expect(desc).not.toContain('Cori');
      expect(desc).not.toContain('22 kHz');
      expect(desc).not.toContain('CC0');
      const detail = row.querySelector('details.voice-detail') as HTMLDetailsElement;
      expect(detail.open).toBe(false);
      expect(hasButton(row, '试听')).toBe(true);
      expect(hasButton(row, '下载')).toBe(true);
    }
    expect(rowFor('美式女声').querySelector('details')?.textContent).toContain('LJSpeech Medium');
    expect(rowFor('美式男声').querySelector('details')?.textContent).toContain('CC0');
    expect(rowFor('英式女声').querySelector('details')?.textContent).toContain('CC BY 4.0');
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

    const gb = rowFor('英式女声');
    rowButton(gb, '试听').click();
    flushSync();
    expect(api.playVoicePreview).toHaveBeenLastCalledWith('piper:gb-female');
    expect(hasButton(gb, '停止')).toBe(true);
    expect(hasButton(female, '试听')).toBe(true);

    // The interrupted first preview resolves late and must not disturb the active one.
    resolvers[0]('stopped');
    await Promise.resolve();
    flushSync();
    expect(hasButton(gb, '停止')).toBe(true);

    rowButton(gb, '停止').click();
    flushSync();
    expect(api.stopSpeaking).toHaveBeenCalledTimes(1);
    expect(hasButton(gb, '试听')).toBe(true);
    expect(api.installLocalModel).not.toHaveBeenCalled();
  });

  it('shows download progress with loaded / total · percent and cancels in place', async () => {
    let signal: AbortSignal | undefined;
    api.installLocalModel.mockImplementation(
      (pack: string, opts: { signal: AbortSignal; onProgress: (p: { pack: string; loadedBytes: number; totalBytes: number }) => void }) => {
        signal = opts.signal;
        opts.onProgress({ pack, loadedBytes: 32e6, totalBytes: 63.4e6 });
        return new Promise((_resolve, reject) =>
          opts.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        );
      }
    );
    await render();

    const gb = rowFor('英式女声');
    rowButton(gb, '下载').click();
    flushSync();
    await vi.waitFor(() => expect(body()).toContain('32 MB / 63 MB · 50%'));
    expect(api.installLocalModel).toHaveBeenCalledWith('tts-std-gb-female', expect.anything());
    expect(document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('50');

    rowButton(gb, '取消').click();
    flushSync();
    expect(signal?.aborted).toBe(true);
    await vi.waitFor(() => expect(body()).not.toContain('32 MB / 63 MB'));
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it('refreshes after install, auto-selects a voice when none was chosen, and switches between installed voices', async () => {
    api.installLocalModel.mockImplementation(async (pack: string) => {
      packStates[pack] = 'installed';
    });
    await render();

    const gb = rowFor('英式女声');
    rowButton(gb, '下载').click();
    await vi.waitFor(() => expect(api.setVoiceId).toHaveBeenCalledWith('piper:gb-female'));
    await vi.waitFor(() => expect(rowFor('英式女声').textContent).toContain('使用中'));
    expect(hasButton(rowFor('英式女声'), '使用')).toBe(false);
    expect(hasButton(rowFor('英式女声'), '删除')).toBe(true);
    expect(hasButton(rowFor('英式女声'), '下载')).toBe(false);

    // Install another voice while one is already selected: it does not take over silently.
    packStates['tts-std-male'] = 'installed';
    api.setVoiceId.mockClear();
    const male = rowFor('美式男声');
    rowButton(male, '下载').click();
    await vi.waitFor(() => expect(hasButton(rowFor('美式男声'), '使用')).toBe(true));
    expect(api.setVoiceId).not.toHaveBeenCalledWith('piper:male');

    rowButton(rowFor('美式男声'), '使用').click();
    flushSync();
    expect(api.setVoiceId).toHaveBeenCalledWith('piper:male');
    expect(rowFor('美式男声').textContent).toContain('使用中');
    expect(rowFor('英式女声').textContent).not.toContain('使用中');
  });

  it('falls back to another installed voice on delete, and clears to system voice when none remain', async () => {
    savedVoice = 'piper:gb-female';
    packStates = { 'tts-std-female': 'installed', 'tts-std-gb-female': 'installed' };
    await render();
    expect(rowFor('英式女声').textContent).toContain('使用中');

    const gb = rowFor('英式女声');
    rowButton(gb, '删除').click();
    flushSync();
    expect(api.removeLocalModel).not.toHaveBeenCalled();
    expect(rowButton(gb, '确认删除')).toBeTruthy();
    expect(rowButton(gb, '不删了')).toBeTruthy();
    rowButton(gb, '确认删除').click();
    await vi.waitFor(() => expect(api.removeLocalModel).toHaveBeenCalledWith('tts-std-gb-female'));
    await vi.waitFor(() => expect(api.setVoiceId).toHaveBeenCalledWith('piper:female'));
    await vi.waitFor(() => expect(rowFor('美式女声').textContent).toContain('使用中'));

    packStates['tts-std-female'] = 'not-installed';
    api.setVoiceId.mockClear();
    const female = rowFor('美式女声');
    rowButton(female, '删除').click();
    flushSync();
    rowButton(female, '确认删除').click();
    await vi.waitFor(() => expect(api.setVoiceId).toHaveBeenCalledWith(null));
    await vi.waitFor(() => expect(body()).not.toContain('使用中'));
  });

  it('keeps preview in browsers while showing a gentle desktop-only download note', async () => {
    await render({ desktop: false });
    const text = body();
    expect(text.match(/下载离线语音包请使用桌面版；当前可直接使用下方系统语音/g)?.length).toBe(3);
    for (const row of rows()) {
      expect(hasButton(row, '试听')).toBe(true);
      expect(hasButton(row, '下载')).toBe(false);
      expect(hasButton(row, '取消')).toBe(false);
    }
    rowButton(rowFor('美式男声'), '试听').click();
    flushSync();
    expect(api.playVoicePreview).toHaveBeenCalledWith('piper:male');
  });

  it('offers the system voice select and preview via speakWord', async () => {
    await render();
    const select = document.querySelector<HTMLSelectElement>('#system-voice-select');
    expect(select).not.toBeNull();
    await vi.waitFor(() => expect(select?.options.length ?? 0).toBeGreaterThan(0));
    const systemPreview = document.querySelector<HTMLButtonElement>('.system-voice .btn-accent');
    expect(systemPreview).not.toBeNull();
    expect(systemPreview!.disabled).toBe(false);
    select!.value = 'sys-en-us';
    select!.dispatchEvent(new Event('change', { bubbles: true }));
    expect(api.setVoiceId).toHaveBeenCalledWith('sys-en-us');

    systemPreview!.click();
    expect(api.speakWord).toHaveBeenCalledWith('Reading makes a full person.');
  });

  it('disables the system-voice preview while an offline voice is active and no specific system voice is chosen', async () => {
    savedVoice = 'piper:female';
    packStates = { 'tts-std-female': 'installed' };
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
