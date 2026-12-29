import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import LocalModelsCard from './LocalModelsCard.svelte';

type Status = { pack: string; state: string; modelId: string; sizeBytes: number; installedBytes?: number; error?: string };

const api = vi.hoisted(() => ({
  listLocalModels: vi.fn(),
  installLocalModel: vi.fn(),
  removeLocalModel: vi.fn(async () => {}),
  onLocalModelsChanged: vi.fn(() => () => {}),
  getSemanticIndexStatus: vi.fn(async () => ({ available: true, indexed: 120, pending: 3, running: false })),
  rebuildSemanticIndex: vi.fn(async () => ({ available: true, indexed: 123, pending: 0, running: false })),
  onSemanticIndexChanged: vi.fn(() => () => {})
}));
vi.mock('../../lib', () => api);

const packs = (state: Partial<Record<string, string>> = {}): Status[] => [
  { pack: 'embedding', state: state.embedding ?? 'not-installed', modelId: 'Xenova/multilingual-e5-small', sizeBytes: 118e6 },
  {
    pack: 'asr-sensevoice',
    state: state['asr-sensevoice'] ?? 'not-installed',
    modelId: 'csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17',
    sizeBytes: 239_549_735
  },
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
    pack: 'tts-natural',
    state: state['tts-natural'] ?? 'not-installed',
    modelId: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    sizeBytes: 93.93149e6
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
  await vi.waitFor(() => expect(rows()).toHaveLength(3));
}

describe('LocalModelsCard', () => {
  it('lists SenseVoiceSmall instead of legacy Whisper packs and downloads nothing until a click', async () => {
    await render();
    expect(body()).toContain('语义检索');
    expect(body()).toContain('语音转写（SenseVoiceSmall）');
    expect(body()).toContain('约 240 MB');
    expect(body()).not.toContain('语音转写 · 标准');
    expect(body()).not.toContain('语音转写 · 高精度');
    expect(api.installLocalModel).not.toHaveBeenCalled();
  });

  it('keeps only the three core packs and filters all TTS packs out of 数据 settings', async () => {
    await render();
    const core = Array.from(document.querySelectorAll('ul.packs > li.pack'));
    expect(core).toHaveLength(3);
    expect(core.map((node) => node.querySelector('strong')?.childNodes[0]?.textContent?.trim())).toEqual([
      '语义检索',
      '语音转写（SenseVoiceSmall）',
      '英语发音评分'
    ]);
    expect(document.querySelector('.voice-group')).toBeNull();
    expect(document.querySelector('details')).toBeNull();
    expect(body()).not.toContain('英语离线语音包');
    expect(body()).not.toContain('管理语音包');
    expect(body()).not.toContain('前往阅读与语音');
    expect(body()).not.toContain('英语标准女声');
    expect(body()).not.toContain('英语标准男声');
    expect(body()).not.toContain('英语标准英音女声');
    expect(body()).not.toContain('自然语音');
    expect(body()).not.toContain('Kokoro');
    expect(body()).not.toContain('tts-en-');
  });

  it('shows progress while installing SenseVoiceSmall and lets the user cancel', async () => {
    let signal: AbortSignal | undefined;
    api.installLocalModel.mockImplementation((_pack: string, opts: { signal: AbortSignal; onProgress: (p: unknown) => void }) => {
      signal = opts.signal;
      opts.onProgress({ pack: 'asr-sensevoice', loadedBytes: 120e6, totalBytes: 240e6 });
      return new Promise((_res, rej) => opts.signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
    });
    await render();
    buttonIn(rows()[1], '安装').click();
    flushSync();
    await vi.waitFor(() => expect(body()).toContain('120 MB / 240 MB（50%）'));
    expect(api.installLocalModel).toHaveBeenCalledWith('asr-sensevoice', expect.anything());
    buttonIn(rows()[1], '取消下载').click();
    expect(signal?.aborted).toBe(true);
    await vi.waitFor(() => expect(body()).not.toContain('120 MB / 240 MB'));
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it('does not render or manage installed voice packs from 数据 settings', async () => {
    api.listLocalModels.mockResolvedValue(packs({ 'tts-std-female': 'installed', 'tts-natural': 'installed' }));
    await render();
    expect(rows()).toHaveLength(3);
    expect(body()).not.toContain('已内置');
    expect(body()).not.toContain('已安装 2 / 3');
    expect(body()).not.toContain('tts-en-ljspeech-medium-v1');
    expect(body()).not.toContain('Kokoro-82M-v1.0-ONNX');
    expect(api.removeLocalModel).not.toHaveBeenCalled();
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

  it('does not offer a download source selector and keeps the CNB release note', async () => {
    await render();
    expect(document.querySelector('select')).toBeNull();
    expect(body()).not.toContain('下载来源');
    expect(body()).toContain('CNB 仓库 learningos-release');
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
    expect(body()).toContain('CNB 仓库 learningos-release');
    expect(body()).not.toContain('发布版不内置语音包');

    buttonIn(pronunciation, '安装').click();
    await vi.waitFor(() =>
      expect(api.installLocalModel).toHaveBeenCalledWith('pronunciation-en', expect.anything())
    );
  });

  it('never lists TTS packs, high-quality voice packs, or installs them from this card', async () => {
    api.installLocalModel.mockClear();
    await render();
    expect(body()).not.toContain('英语标准女声');
    expect(body()).not.toContain('英语标准男声');
    expect(body()).not.toContain('英语标准英音女声');
    expect(body()).not.toContain('自然语音');
    expect(body()).not.toContain('Kokoro');
    expect(body()).not.toContain('LJSpeech');
    expect(body()).not.toContain('Joe 标准男声');
    expect(body()).not.toContain('Cori 标准英音女声');
    expect(body()).not.toContain('高清英语朗读语音');
    expect(body()).not.toContain('Lessac');
    expect(body()).not.toContain('tts-en-');
    expect(api.installLocalModel).not.toHaveBeenCalled();
    expect(api.removeLocalModel).not.toHaveBeenCalled();
  });
});
