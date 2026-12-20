import { afterEach, expect, it, vi } from 'vitest';
import * as piper from '../piper';
import * as tts from '../tts';
import * as storage from '../storage/api';
import { removeLocalModel, installLocalModel, listLocalModels } from '../local-ai';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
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
    'embedding', 'asr-base', 'asr-small', 'pronunciation-en', 'tts-std-female', 'tts-std-male', 'tts-std-gb-female'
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
  expect(list.find((pack) => pack.pack === 'tts-std-gb-female')).toMatchObject({
    state: 'unsupported',
    error: '请在桌面版安装标准英音女声语音包',
    modelId: 'learningos-release/tts-en-cori-medium-v1',
    sizeBytes: 63230285
  });
  await expect(installLocalModel('tts-std-gb-female')).rejects.toThrow('请在桌面版安装标准英音女声语音包');
});

it('resets Cori after desktop install and removes only its own preference on successful deletion', async () => {
  const pack = 'tts-std-gb-female';
  vi.stubGlobal('Worker', class {});
  vi.spyOn(storage, 'token').mockReturnValue('fixture');
  vi.spyOn(storage, 'api').mockResolvedValue([{ pack, installedBytes: 63230285, installedAt: 1 }]);
  const request = vi.spyOn(storage, 'request').mockResolvedValue(new Response())
    .mockResolvedValueOnce(new Response('{"installed":true}\n'));
  tts.setVoiceId(tts.PIPER_GB_FEMALE_VOICE_ID);
  const reset = vi.spyOn(piper, 'resetPiper');
  const clear = vi.spyOn(tts, 'clearWordAudioCache');
  await installLocalModel(pack);
  expect(reset).toHaveBeenCalled();
  expect(clear).toHaveBeenCalled();
  request.mockRejectedValueOnce(new Error('failed'));
  await expect(removeLocalModel(pack)).rejects.toThrow('failed');
  expect(tts.getVoiceId()).toBe(tts.PIPER_GB_FEMALE_VOICE_ID);
  await removeLocalModel(pack);
  expect(tts.getVoiceId()).toBeNull();
  tts.setVoiceId(tts.PIPER_MALE_VOICE_ID);
  await removeLocalModel(pack);
  expect(tts.getVoiceId()).toBe(tts.PIPER_MALE_VOICE_ID);
});
