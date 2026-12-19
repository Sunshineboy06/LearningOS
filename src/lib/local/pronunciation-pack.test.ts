import { afterEach, expect, it, vi } from 'vitest';
import { installLocalModel, listLocalModels } from '../local-ai';

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('marks pronunciation-en as desktop-only in the browser while exposing its metadata', async () => {
  vi.stubGlobal('Worker', class {});
  vi.stubGlobal('caches', {
    has: async () => false,
    open: async () => ({}),
    delete: async () => false
  });
  const list = await listLocalModels();
  expect(list.map((pack) => pack.pack)).toEqual([
    'embedding', 'asr-base', 'asr-small', 'pronunciation-en'
  ]);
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
});
