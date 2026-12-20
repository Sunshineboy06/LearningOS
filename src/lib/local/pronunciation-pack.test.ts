import { afterEach, expect, it, vi } from 'vitest';
import { installLocalModel, listLocalModels } from '../local-ai';

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('marks desktop-only CNB model packs as unsupported in the browser while exposing their metadata', async () => {
  vi.stubGlobal('Worker', class {});
  vi.stubGlobal('caches', {
    has: async () => false,
    open: async () => ({}),
    delete: async () => false
  });
  const list = await listLocalModels();
  expect(list.map((pack) => pack.pack)).toEqual([
    'embedding', 'asr-base', 'asr-small', 'pronunciation-en', 'tts-std-female', 'tts-std-male'
  ]);
  expect(list.some((pack) => (pack.pack as string) === 'tts-high-en')).toBe(false);
  const pronunciation = list.find((pack) => pack.pack === 'pronunciation-en')!;
  expect(pronunciation).toMatchObject({
    state: 'unsupported',
    error: '请在桌面版安装英语发音评分包',
    modelId: 'learningos-release/pronunciation-en-v1',
    sizeBytes: 76361980
  });
  await expect(installLocalModel('pronunciation-en')).rejects.toThrow('请在桌面版安装英语发音评分包');
  expect((await listLocalModels()).find((pack) => pack.pack === 'pronunciation-en')).toMatchObject({
    state: 'unsupported',
    error: '请在桌面版安装英语发音评分包'
  });
  const femaleVoice = list.find((pack) => pack.pack === 'tts-std-female')!;
  expect(femaleVoice).toMatchObject({
    state: 'unsupported',
    error: '请在桌面版安装标准女声语音包',
    modelId: 'learningos-release/tts-en-ljspeech-medium-v1',
    sizeBytes: 63537987
  });
  await expect(installLocalModel('tts-std-female')).rejects.toThrow('请在桌面版安装标准女声语音包');
  const maleVoice = list.find((pack) => pack.pack === 'tts-std-male')!;
  expect(maleVoice).toMatchObject({
    state: 'unsupported',
    error: '请在桌面版安装标准男声语音包',
    modelId: 'learningos-release/tts-en-joe-medium-v1',
    sizeBytes: 63229749
  });
  await expect(installLocalModel('tts-std-male')).rejects.toThrow('请在桌面版安装标准男声语音包');
});
