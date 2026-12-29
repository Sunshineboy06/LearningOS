import { beforeEach, expect, it, vi } from 'vitest';
import { seedCourses } from '../study-fixture';
import { db } from '../db';
import { addLessonAssets, createLesson, getLessonAssetBlob, listLessonAssets, deleteLesson } from '../lessons';
import { listTrashItems, purgeTrashItem, restoreTrashItem } from '../trash';
import { transcribeAudioBlob, transcribeLessonAudio, warmLocalSpeech } from '../local-ai';
import { retrieveCompanionEvidence } from '../evidence';
import { request } from '../storage/api';
import { list, service } from './packs';
import { transcribe, wavSource, decodedSource, checkDuration, RATE } from './audio';

vi.mock('./packs', () => ({ list: vi.fn(), service: vi.fn(() => true) }));
vi.mock('../storage/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../storage/api')>()),
  request: vi.fn()
}));

function makeWavBytes(seconds = 1, amplitude = 16384): Uint8Array<ArrayBuffer> {
  const sampleCount = Math.round(RATE * seconds);
  const data = new Uint8Array(44 + sampleCount * 2);
  const v = new DataView(data.buffer);
  for (const [index, text] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']] as const) {
    data.set(new TextEncoder().encode(text), index);
  }
  v.setUint32(4, data.length - 8, true);
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true);
  v.setUint32(28, RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  v.setUint32(40, sampleCount * 2, true);
  new Int16Array(data.buffer, 44).fill(amplitude);
  return data;
}

beforeEach(() => {
  vi.mocked(service).mockReturnValue(true);
  vi.mocked(list).mockResolvedValue([
    {
      pack: 'asr-sensevoice',
      modelId: 'csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17',
      sizeBytes: 239_549_735,
      state: 'installed'
    }
  ]);
  vi.mocked(request).mockReset();
});

async function setup() {
  await seedCourses('course');
  const lesson = await createLesson({ spaceId: 'course' });
  const wav = makeWavBytes(1);
  const { added: [audio, subtitle] } = await addLessonAssets(lesson.id, [
    new File([wav], '录音.wav', { type: 'audio/wav' }),
    new File(['1\n00:00:10,000 --> 00:00:13,000\n字幕文本'], '视频.srt', { type: 'text/plain' })
  ]);
  return { lesson, audio, subtitle };
}

it('leaves imported subtitles usable without a pack, requires desktop and accepts only recordings', async () => {
  const { audio, subtitle } = await setup();
  vi.mocked(list).mockResolvedValue([]);
  expect(subtitle.text).toBe('[00:10] 字幕文本');
  await expect(transcribeLessonAudio(subtitle.id)).rejects.toThrow('仅支持');
  await expect(transcribeLessonAudio(audio.id)).rejects.toThrow('安装');
  vi.mocked(service).mockReturnValue(false);
  await expect(transcribeLessonAudio(audio.id)).rejects.toThrow('桌面');
  expect(await warmLocalSpeech()).toBe(false);
  expect(request).not.toHaveBeenCalled();
});

it('saves locally via SenseVoiceSmall, links evidence, preserves progress and restores replaced versions independently', async () => {
  const { lesson, audio } = await setup();
  const stages: string[] = [];
  vi.mocked(request).mockImplementation(async (endpoint, init) => {
    if (endpoint === '/asr/sensevoice/warm') {
      expect((await db.lessonAssets.get(audio.id))?.processState).toBe('processing');
      return Response.json({ ok: true });
    }
    expect(endpoint).toBe('/asr/sensevoice/transcribe?language=auto&itn=1');
    expect(init?.body).toBeInstanceOf(ArrayBuffer);
    expect((init?.body as ArrayBuffer).byteLength).toBe(RATE * 2);
    return Response.json({ text: '微积分的基本定理' });
  });
  const old = await transcribeLessonAudio(audio.id, { onProgress: (p) => stages.push(p.stage) });
  expect(stages).toEqual(['loading-model', 'decoding', 'transcribing', 'transcribing', 'saving']);
  expect(old).toMatchObject({
    kind: 'transcript',
    lessonId: lesson.id,
    sourceAssetId: audio.id,
    name: '录音.wav · 本地转写',
    text: '[00:00] 微积分的基本定理',
    processState: 'done',
    verified: false
  });
  expect(await (await getLessonAssetBlob(old.id))?.text()).toBe(old.text);
  expect((await retrieveCompanionEvidence('微积分', { lessonId: lesson.id }))[0].assetId).toBe(old.id);
  await expect(transcribeLessonAudio(audio.id)).rejects.toThrow('替换');

  vi.mocked(request).mockImplementation(async (endpoint) =>
    endpoint.startsWith('/asr/sensevoice/warm')
      ? Response.json({ ok: true })
      : Response.json({ text: '新的版本' })
  );
  const next = await transcribeLessonAudio(audio.id, { pack: 'asr-sensevoice', language: 'zh', replace: true });
  expect(next.id).not.toBe(old.id);
  expect((await listLessonAssets(lesson.id)).some((a) => a.id === old.id)).toBe(false);
  const [trash] = await listTrashItems();
  expect(trash.entityId).toBe(old.id);
  await deleteLesson(lesson.id);
  await restoreTrashItem('lesson:' + lesson.id);
  expect((await db.lessonAssets.get(old.id))?.deletedAt).toBeDefined();
  expect(await restoreTrashItem(trash.id)).toBe(true);
  expect((await db.lessonAssets.get(old.id))?.deletedAt).toBeUndefined();
  expect((await listLessonAssets(lesson.id)).filter((a) => a.sourceAssetId === audio.id)).toEqual([next]);
  await transcribeLessonAudio(audio.id, { replace: true });
  expect(await purgeTrashItem('transcript:' + next.id)).toBe(true);
  expect(await db.lessonAssets.get(next.id)).toBeUndefined();
  expect((await db.objects.get(next.sha256))?.refCount).toBe(1);
  expect(fetch).not.toHaveBeenCalled();
});

it('stops before saving on cancellation, rolls back replacement and records genuine failures', async () => {
  const { audio } = await setup();
  vi.mocked(request).mockImplementation(async (endpoint) =>
    endpoint.startsWith('/asr/sensevoice/warm')
      ? Response.json({ ok: true })
      : Response.json({ text: '原转写' })
  );
  const old = await transcribeLessonAudio(audio.id);
  const c = new AbortController();
  await expect(transcribeLessonAudio(audio.id, {
    signal: c.signal,
    replace: true,
    onProgress: (p) => { if (p.stage === 'saving') c.abort(); }
  })).rejects.toMatchObject({ name: 'AbortError' });
  expect((await db.lessonAssets.get(audio.id))?.processState).toBe('done');
  expect(await listTrashItems()).toEqual([]);

  vi.mocked(request).mockRejectedValueOnce(new Error('模型加载失败'));
  await expect(transcribeLessonAudio(audio.id, { replace: true })).rejects.toThrow('模型加载失败');
  expect(await db.lessonAssets.get(audio.id)).toMatchObject({ processState: 'failed', processError: '模型加载失败' });
  expect(await db.lessonAssets.get(old.id)).toEqual(old);
  expect(await db.lessonAssets.count()).toBe(3);
});

it('transcribes a microphone clip locally via SenseVoiceSmall into plain text without saving a lesson asset', async () => {
  const stages: string[] = [];
  vi.mocked(request).mockImplementation(async (endpoint) => {
    if (endpoint === '/asr/sensevoice/warm') return Response.json({ ok: true });
    expect(endpoint).toBe('/asr/sensevoice/transcribe?language=en&itn=1');
    return Response.json({ text: 'Hello SenseVoice.' });
  });
  expect(await warmLocalSpeech()).toBe(true);
  const blob = new Blob([makeWavBytes(1)], { type: 'audio/wav' });
  const text = await transcribeAudioBlob(blob, {
    language: 'en',
    onProgress: (p) => stages.push(p.stage)
  });
  expect(text).toBe('Hello SenseVoice.');
  expect(stages).toEqual(['loading-model', 'decoding', 'transcribing', 'transcribing', 'saving']);
  expect(await db.lessonAssets.count()).toBe(0);

  vi.mocked(list).mockResolvedValue([]);
  await expect(transcribeAudioBlob(blob)).rejects.toThrow('安装');
  vi.mocked(list).mockResolvedValue([
    {
      pack: 'asr-sensevoice',
      modelId: 'csukuangfj/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-2024-07-17',
      sizeBytes: 1,
      state: 'installed'
    }
  ]);
  await expect(transcribeAudioBlob(new Blob([]))).rejects.toThrow('没有录到声音');
});

it('resamples stereo PCM, detects invalid durations, chunks with two-second seams and deduplicates', async () => {
  const data = new Uint8Array(44 + 32000 * 4);
  const v = new DataView(data.buffer);
  for (const [index, text] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']] as const) data.set(new TextEncoder().encode(text), index);
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, 32000, true); v.setUint16(34, 16, true); v.setUint32(40, data.length - 44, true);
  new Int16Array(data.buffer, 44).fill(16384);
  const source = await wavSource(new Blob([data]));
  const pcm = await source!.read(0, 1);
  expect(pcm.length).toBe(RATE);
  expect(pcm[0]).toBe(.5);
  v.setUint32(40, 32000 * 4 * 7201, true);
  await expect(wavSource(new Blob([data]))).rejects.toThrow('2 小时');
  expect(() => checkDuration(7200)).not.toThrow();
  const speech = decodedSource([new Float32Array(RATE * 60).fill(.2)]);
  const recognize = vi.fn().mockResolvedValueOnce('这叫做局部极限。').mockResolvedValueOnce('局部极限，英文是 Local Limit')
    .mockResolvedValueOnce('local limit 表示极限。');
  const progress = vi.fn();
  const result = await transcribe(speech, 'auto', recognize, progress);
  expect(result).toBe('[00:00] 这叫做局部极限。\n[00:28] 英文是 Local Limit\n[00:56] 表示极限。');
  expect(progress.mock.calls.map(([done]) => done)).toEqual([0, 30, 58, 60]);
  expect(recognize.mock.calls[0][1]).toEqual({ task: 'transcribe' });
  expect(fetch).not.toHaveBeenCalled();
});
