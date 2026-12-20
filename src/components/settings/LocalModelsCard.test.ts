import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import LocalModelsCard from './LocalModelsCard.svelte';

type Status = { pack: string; state: string; modelId: string; sizeBytes: number; installedBytes?: number; error?: string };

const api = vi.hoisted(() => ({
  BUNDLED_PIPER_VOICE_AVAILABLE: false,
  listLocalModels: vi.fn(),
  installLocalModel: vi.fn(),
  removeLocalModel: vi.fn(async () => {}),
  getModelDownloadSource: vi.fn(() => 'mirror'),
  setModelDownloadSource: vi.fn(),
  onLocalModelsChanged: vi.fn(() => () => {}),
  getSemanticIndexStatus: vi.fn(async () => ({ available: true, indexed: 120, pending: 3, running: false })),
  rebuildSemanticIndex: vi.fn(async () => ({ available: true, indexed: 123, pending: 0, running: false })),
  onSemanticIndexChanged: vi.fn(() => () => {})
}));
vi.mock('../../lib', () => api);

const packs = (state: Partial<Record<string, string>> = {}): Status[] => [
  { pack: 'embedding', state: state.embedding ?? 'not-installed', modelId: 'Xenova/multilingual-e5-small', sizeBytes: 118e6 },
  { pack: 'asr-base', state: state['asr-base'] ?? 'not-installed', modelId: 'Xenova/whisper-base', sizeBytes: 80e6 },
  { pack: 'asr-small', state: state['asr-small'] ?? 'not-installed', modelId: 'Xenova/whisper-small', sizeBytes: 250e6 },
  {
    pack: 'pronunciation-en',
    state: state['pronunciation-en'] ?? 'not-installed',
    modelId: 'learningos-release/pronunciation-en-v1',
    sizeBytes: 76e6
  },
  {
    pack: 'tts-std-female',
    state: state['tts-std-female'] ?? 'not-installed',
    modelId: 'learningos-release/tts-en-ljspeech-medium-v1',
    sizeBytes: 63.537987e6
  },
  {
    pack: 'tts-std-male',
    state: state['tts-std-male'] ?? 'not-installed',
    modelId: 'learningos-release/tts-en-joe-medium-v1',
    sizeBytes: 63.229749e6
  },
  {
    pack: 'tts-std-gb-female',
    state: state['tts-std-gb-female'] ?? 'not-installed',
    modelId: 'learningos-release/tts-en-cori-medium-v1',
    sizeBytes: 63.4e6
  }
];

let app: ReturnType<typeof mount>;
const body = () => document.body.textContent ?? '';
const rows = () => Array.from(document.querySelectorAll('li.pack'));
const buttonIn = (row: Element, label: string) => {
  const node = Array.from(row.querySelectorAll('button')).find((b) => b.textContent?.trim() === label);
  if (!node) throw new Error('找不到按钮 ' + label);
  return node as HTMLButtonElement;
};

beforeEach(() => {
  vi.clearAllMocks();
  api.listLocalModels.mockResolvedValue(packs());
});
afterEach(async () => {
  await unmount(app);
});

async function render() {
  app = mount(LocalModelsCard, { target: document.body });
  await vi.waitFor(() => expect(rows()).toHaveLength(7));
}

describe('LocalModelsCard', () => {
  it('lists every pack with its size and downloads nothing until a click', async () => {
    await render();
    expect(body()).toContain('语义检索');
    expect(body()).toContain('语音转写 · 标准');
    expect(body()).toContain('约 250 MB');
    expect(api.installLocalModel).not.toHaveBeenCalled();
  });

  it('keeps the four AI packs on top and folds the three voice packs into one compact group', async () => {
    await render();
    const core = Array.from(document.querySelectorAll('ul.packs:not(.voice-packs) > li.pack'));
    const voice = Array.from(document.querySelectorAll('ul.voice-packs > li.pack'));
    expect(core).toHaveLength(4);
    expect(voice).toHaveLength(3);
    expect(core.every((node) => !node.textContent?.includes('英语标准'))).toBe(true);

    const group = document.querySelector<HTMLElement>('.voice-group');
    expect(group).not.toBeNull();
    expect(group!.textContent).toContain('英语离线语音包');
    expect(group!.textContent).toContain('已安装 0 / 3 · 全套约 190 MB');
    const link = group!.querySelector<HTMLAnchorElement>('.voice-group-link');
    expect(link?.getAttribute('href')).toBe('#/settings?tab=reading');
    expect(link?.textContent).toContain('前往阅读与语音试听或切换');
    const details = group!.querySelector<HTMLDetailsElement>('details.voice-group-details');
    expect(details?.open).toBe(false);
    expect(details?.querySelector('summary')?.textContent).toContain('管理语音包');
  });

  it('shows progress while installing and lets the user cancel', async () => {
    let signal: AbortSignal | undefined;
    api.installLocalModel.mockImplementation((_pack: string, opts: { signal: AbortSignal; onProgress: (p: unknown) => void }) => {
      signal = opts.signal;
      opts.onProgress({ pack: 'asr-base', loadedBytes: 40e6, totalBytes: 80e6 });
      return new Promise((_res, rej) => opts.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
    });
    await render();
    buttonIn(rows()[1], '安装').click();
    flushSync();
    await vi.waitFor(() => expect(body()).toContain('40 MB / 80 MB（50%）'));
    expect(api.installLocalModel).toHaveBeenCalledWith('asr-base', expect.anything());
    buttonIn(rows()[1], '取消下载').click();
    expect(signal?.aborted).toBe(true);
    await vi.waitFor(() => expect(body()).not.toContain('40 MB / 80 MB'));
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it('reports only the installed voice packs size while keeping the full-set size visible', async () => {
    api.listLocalModels.mockResolvedValue(packs({ 'tts-std-gb-female': 'installed' }));
    await render();
    const group = document.querySelector<HTMLElement>('.voice-group')!;
    expect(group.textContent).toContain('已安装 1 / 3 · 已占 63 MB（全套约 190 MB）');
    expect(group.textContent).not.toContain('已安装 0 / 3');
  });

  it('shows the install error in Chinese', async () => {
    api.installLocalModel.mockRejectedValue(new Error('连不上 hf-mirror.com，请检查网络。'));
    await render();
    buttonIn(rows()[0], '安装').click();
    await vi.waitFor(() => expect(body()).toContain('连不上 hf-mirror.com'));
  });

  it('asks before removing and shows the index status for the embedding pack', async () => {
    api.listLocalModels.mockResolvedValue(packs({ embedding: 'installed' }));
    await render();
    await vi.waitFor(() => expect(body()).toContain('已索引 120 条，还有 3 条等空闲时处理'));
    buttonIn(rows()[0], '删除').click();
    flushSync();
    expect(api.removeLocalModel).not.toHaveBeenCalled();
    buttonIn(rows()[0], '确认删除').click();
    await vi.waitFor(() => expect(api.removeLocalModel).toHaveBeenCalledWith('embedding'));
  });

  it('remembers the download source', async () => {
    await render();
    const select = document.querySelector('select') as HTMLSelectElement;
    select.value = 'official';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(api.setModelDownloadSource).toHaveBeenCalledWith('official');
  });

  it('shows the local pronunciation pack and installs it from CNB Release', async () => {
    api.installLocalModel.mockResolvedValue(undefined);
    await render();
    const pronunciation = rows().find((row) => row.textContent?.includes('英语发音评分'))!;
    expect(pronunciation).toBeTruthy();
    expect(pronunciation.textContent).toContain('跟读录音在本机评分');
    expect(pronunciation.textContent).toContain('只在本机计算，不上传录音');
    expect(pronunciation.textContent).toContain('约 76 MB');
    expect(pronunciation.textContent).toContain('learningos-release/pronunciation-en-v1');
    expect(pronunciation.textContent).toContain('CNB Release');
    expect(body()).toContain('英语语音包从 learningos-release 仓库获取');
    expect(body()).toContain('发布版不内置语音包');

    buttonIn(pronunciation, '安装').click();
    await vi.waitFor(() =>
      expect(api.installLocalModel).toHaveBeenCalledWith('pronunciation-en', expect.anything())
    );
  });

  it('shows the optional standard female and male voice packs and installs them from CNB Release', async () => {
    api.installLocalModel.mockClear();
    api.installLocalModel.mockResolvedValue(undefined);
    await render();
    const female = rows().find((row) => row.textContent?.includes('英语标准女声'))!;
    expect(female).toBeTruthy();
    expect(female.textContent).toContain('LJSpeech 标准女声');
    expect(female.textContent).toContain('约 64 MB');
    expect(female.textContent).toContain('learningos-release/tts-en-ljspeech-medium-v1');
    expect(female.textContent).toContain('CNB Release');
    buttonIn(female, '安装').click();
    await vi.waitFor(() =>
      expect(api.installLocalModel).toHaveBeenCalledWith('tts-std-female', expect.anything())
    );

    const male = rows().find((row) => row.textContent?.includes('英语标准男声'))!;
    expect(male).toBeTruthy();
    expect(male.textContent).toContain('Joe 标准男声');
    expect(male.textContent).toContain('约 63 MB');
    expect(male.textContent).toContain('learningos-release/tts-en-joe-medium-v1');
    buttonIn(male, '安装').click();
    await vi.waitFor(() =>
      expect(api.installLocalModel).toHaveBeenCalledWith('tts-std-male', expect.anything())
    );

    const gb = rows().find((row) => row.textContent?.includes('英语标准英音女声'))!;
    expect(gb).toBeTruthy();
    expect(gb.textContent).toContain('Cori 标准英音女声');
    expect(gb.textContent).toContain('英音');
    expect(gb.textContent).toContain('CC BY 4.0');
    expect(gb.textContent).toContain('约 63 MB');
    expect(gb.textContent).toContain('learningos-release/tts-en-cori-medium-v1');
    buttonIn(gb, '安装').click();
    await vi.waitFor(() =>
      expect(api.installLocalModel).toHaveBeenCalledWith('tts-std-gb-female', expect.anything())
    );
  });

  it('lists only the three standard voices and removes the unused high-quality pack', async () => {
    await render();
    expect(body()).not.toContain('高清英语朗读语音');
    expect(body()).not.toContain('Lessac');
  });

  it('shows built-in voices without download buttons in Beta builds', async () => {
    api.BUNDLED_PIPER_VOICE_AVAILABLE = true;
    try {
      await render();
      const female = rows().find((row) => row.textContent?.includes('英语标准女声'))!;
      expect(female.textContent).toContain('已内置');
      expect(female.textContent).toContain('发布版会改为由用户按需选择下载');
      expect(Array.from(female.querySelectorAll('button'))).toHaveLength(0);
      const group = document.querySelector<HTMLElement>('.voice-group')!;
      expect(group.textContent).toContain('已安装 2 / 3 · 已占 127 MB（全套约 190 MB）');
      const gb = rows().find((row) => row.textContent?.includes('英语标准英音女声'))!;
      expect(gb.textContent).toContain('未安装');
      expect(gb.querySelectorAll('button')).toHaveLength(1);
    } finally {
      api.BUNDLED_PIPER_VOICE_AVAILABLE = false;
    }
  });
});
