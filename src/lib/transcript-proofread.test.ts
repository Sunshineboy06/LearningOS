import { beforeEach, expect, it, vi } from 'vitest';
import { seedCourses } from './study-fixture';
import { db } from './db';
import { addLessonAssets, createLesson, listLessonAssets } from './lessons';
import { listTrashItems, restoreTrashItem } from './trash';
import { sha256Hex } from './study-utils';
import { complete, getAiSettings } from './ai';
import { proofreadTranscript } from './transcript-proofread';
import { AiError, type AiSettings, type LessonAsset } from './types';

vi.mock('./ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./ai')>();
  return { ...actual, complete: vi.fn(), getAiSettings: vi.fn() };
});

const settings: AiSettings = { baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model' };
const filler = '函数在闭区间上连续并且存在导数'.repeat(32); // 480 chars, so 3 lines fit in one 1500-char segment

beforeEach(() => {
  vi.mocked(complete).mockReset();
  vi.mocked(getAiSettings).mockReturnValue(settings);
});

function stamp(seconds: number) {
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return `[${mm}:${ss}]`;
}

async function setup(lines: string[], withSource = true) {
  await seedCourses('course');
  const lesson = await createLesson({ spaceId: 'course', title: '高等数学' });
  let sourceAssetId: string | undefined;
  if (withSource) {
    const { added: [audio] } = await addLessonAssets(lesson.id, [new File(['sound'], '录音.wav', { type: 'audio/wav' })]);
    sourceAssetId = audio.id;
  }
  const text = lines.join('\n');
  const bytes = new TextEncoder().encode(text);
  const now = Date.now();
  const transcript: LessonAsset = {
    id: crypto.randomUUID(), lessonId: lesson.id, spaceId: lesson.spaceId, kind: 'transcript',
    name: withSource ? '录音.wav · 本地转写' : '导入转写.txt', mime: 'text/plain',
    size: bytes.byteLength, sha256: await sha256Hex(bytes.buffer),
    text, sourceAssetId, verified: false, processState: 'done', createdAt: now, updatedAt: now
  };
  await db.lessonAssets.add(transcript);
  return { lesson, transcript, sourceAssetId };
}

it('rejects verified transcripts, non-transcripts and missing AI settings without writing', async () => {
  const { lesson, transcript } = await setup(['[00:00] 微积分的基本定理']);
  await db.lessonAssets.update(transcript.id, { verified: true });
  await expect(proofreadTranscript(transcript.id)).rejects.toThrow('已核对的转写不再校对，避免覆盖你的修改。');
  expect(complete).not.toHaveBeenCalled();

  await db.lessonAssets.update(transcript.id, { verified: false });
  vi.mocked(getAiSettings).mockReturnValue(null);
  await expect(proofreadTranscript(transcript.id)).rejects.toThrow('请先在设置里配置 AI 服务。');
  expect(complete).not.toHaveBeenCalled();

  vi.mocked(getAiSettings).mockReturnValue(settings);
  const audio = (await listLessonAssets(lesson.id)).find((asset) => asset.kind === 'audio')!;
  await expect(proofreadTranscript(audio.id)).rejects.toThrow('仅支持校对转写素材。');
  await expect(proofreadTranscript('missing-id')).rejects.toThrow('找不到');
  expect(complete).not.toHaveBeenCalled();
  expect(await listTrashItems()).toEqual([]);
  expect(await db.lessonAssets.get(transcript.id)).toEqual({ ...transcript, verified: false, updatedAt: expect.any(Number) });
  expect(fetch).not.toHaveBeenCalled();
});

it('adopts fenced corrections, falls back per bad segment, moves old version to trash and restores it', async () => {
  const lines = Array.from({ length: 12 }, (_, i) => {
    if (i === 0) return `${stamp(0)} ${filler.replaceAll('函数', '韩束').replaceAll('闭区间', '必区间').replaceAll('导数', '倒数')}`;
    return `${stamp(i * 10)} ${filler}`;
  });
  const { lesson, transcript } = await setup(lines);
  const progress: { done: number; total: number }[] = [];
  let calls = 0;
  let activeCalls = 0;
  let maxConcurrent = 0;

  vi.mocked(complete).mockImplementation(async (_settings, messages, maxTokens, _signal, meta) => {
    const callIndex = calls++;
    activeCalls++;
    maxConcurrent = Math.max(maxConcurrent, activeCalls);
    try {
      expect(maxTokens).toBeGreaterThan(1000);
      expect(meta).toEqual({ feature: 'lesson', spaceId: 'course', temperature: 0 });
      expect(messages[0].content).toContain('同音');
      expect(messages[0].content).toContain('课程术语');
      expect(messages[0].content).toContain('高等数学');
      const input = messages[1].content.split('\n');
      expect(input).toHaveLength(3);
      await Promise.resolve();
      if (callIndex === 0) {
        const fixed = input.map((line, i) => i === 0
          ? line.replaceAll('韩束', '函数').replaceAll('必区间', '闭区间').replaceAll('倒数', '导数')
          : line);
        return '```text\n' + fixed.join('\n') + '\n```';
      }
      if (callIndex === 1) {
        const changed = [...input];
        expect(changed[1].startsWith('[00:40]')).toBe(true);
        changed[1] = '[00:41]' + changed[1].slice('[00:40]'.length);
        return changed.join('\n');
      }
      if (callIndex === 2) return input.slice(0, 2).join('\n'); // one line missing
      return input.map((line, i) => i === 0
        ? '[01:30] ' + '甲乙丙丁戊己庚辛壬癸'.repeat(48)
        : line).join('\n'); // whole line rewritten
    } finally {
      activeCalls--;
    }
  });

  const next = await proofreadTranscript(transcript.id, { onProgress: (p) => progress.push(p) });

  expect(calls).toBe(4);
  expect(maxConcurrent).toBe(1);
  expect(progress).toEqual([
    { done: 3, total: 12 },
    { done: 6, total: 12 },
    { done: 9, total: 12 },
    { done: 12, total: 12 }
  ]);
  expect(next.id).not.toBe(transcript.id);
  expect(next).toMatchObject({
    kind: 'transcript', name: transcript.name, lessonId: lesson.id, spaceId: 'course',
    sourceAssetId: transcript.sourceAssetId, verified: false, processState: 'done', mime: 'text/plain'
  });
  expect(typeof next.proofreadAt).toBe('number');
  const resultLines = next.text!.split('\n');
  expect(resultLines).toHaveLength(12);
  expect(resultLines[0]).toContain('函数');
  expect(resultLines[0]).toContain('闭区间');
  expect(resultLines[0]).toContain('导数');
  expect(resultLines[0]).not.toContain('韩束');
  expect(resultLines.slice(1)).toEqual(lines.slice(1));
  expect(resultLines[4]).toBe(lines[4]);
  expect(resultLines[9]).toBe(lines[9]);

  const old = await db.lessonAssets.get(transcript.id);
  expect(old?.deletedAt).toBeGreaterThan(0);
  expect((await listLessonAssets(lesson.id)).some((asset) => asset.id === transcript.id)).toBe(false);
  const trash = (await listTrashItems()).find((item) => item.entityId === transcript.id);
  expect(trash).toMatchObject({ id: 'transcript:' + transcript.id, entityType: 'lesson', title: transcript.name });

  expect(await restoreTrashItem('transcript:' + transcript.id)).toBe(true);
  const restored = await db.lessonAssets.get(transcript.id);
  expect(restored?.deletedAt).toBeUndefined();
  expect(restored?.text).toBe(transcript.text);
  expect(restored?.name).toBe(transcript.name + '（恢复）');
  expect(restored?.sourceAssetId).toBeUndefined();
  expect((await listLessonAssets(lesson.id)).filter((asset) => asset.kind === 'transcript')
    .map((asset) => asset.id).sort()).toEqual([next.id, transcript.id].sort());
  expect(fetch).not.toHaveBeenCalled();
});

it('aborts without writing anything and stops sending further segments', async () => {
  const lines = Array.from({ length: 6 }, (_, i) => `${stamp(i * 10)} ${filler}`);
  const { transcript } = await setup(lines);
  const objectsBefore = await db.objects.count();
  vi.mocked(complete).mockImplementation(async (_settings, messages) => {
    const input = messages[1].content.split('\n');
    return input.map((line, i) => i === 0 ? line.replace('函数', '韩束') : line).join('\n');
  });
  const controller = new AbortController();
  await expect(proofreadTranscript(transcript.id, {
    signal: controller.signal,
    onProgress: (p) => { if (p.done === 3) controller.abort(); }
  })).rejects.toMatchObject({ name: 'AbortError' });

  expect(complete).toHaveBeenCalledTimes(1);
  expect(await listTrashItems()).toEqual([]);
  expect((await db.lessonAssets.get(transcript.id))?.deletedAt).toBeUndefined();
  expect(await db.lessonAssets.count()).toBe(2);
  expect(await db.objects.count()).toBe(objectsBefore);

  const already = new AbortController();
  already.abort();
  await expect(proofreadTranscript(transcript.id, { signal: already.signal })).rejects.toMatchObject({ name: 'AbortError' });
  expect(complete).toHaveBeenCalledTimes(1);
  expect(await db.lessonAssets.count()).toBe(2);
  expect(await db.objects.count()).toBe(objectsBefore);
  expect(fetch).not.toHaveBeenCalled();
});

it('does not save when no segment was adopted, and reports rate limits in Chinese', async () => {
  const lines = [`${stamp(0)} ${filler}`];
  const { transcript } = await setup(lines);
  const objectsBefore = await db.objects.count();
  vi.mocked(complete).mockResolvedValue(`${stamp(1)} ${filler}`); // timestamp changed
  await expect(proofreadTranscript(transcript.id)).rejects.toThrow('AI 校对没有可采用的修改。');
  expect(await listTrashItems()).toEqual([]);
  expect(await listLessonAssets(transcript.lessonId)).toHaveLength(2); // audio + original transcript
  expect(await db.objects.count()).toBe(objectsBefore);

  vi.mocked(complete).mockRejectedValue(new AiError('http', 'too many requests', 429));
  await expect(proofreadTranscript(transcript.id)).rejects.toThrow('AI 服务暂时限流，请稍后再试。');
  expect(await listTrashItems()).toEqual([]);
  expect((await db.lessonAssets.get(transcript.id))?.deletedAt).toBeUndefined();
  expect(await db.lessonAssets.count()).toBe(2);
  expect(await db.objects.count()).toBe(objectsBefore);
  expect(fetch).not.toHaveBeenCalled();
});

it('proofreads an imported transcript without a recording and keeps the old version restorable', async () => {
  await seedCourses('course');
  const lesson = await createLesson({ spaceId: 'course', title: '高等数学' });
  const original = '[00:00] 如果韩束在必区间上连续\n[00:05] 切线协议等于两个端点连线的协议';
  const { added: [transcript] } = await addLessonAssets(lesson.id, [
    new File([original], '导入转写.txt', { type: 'text/plain' })
  ]);
  expect(transcript.kind).toBe('transcript');
  expect(transcript.sourceAssetId).toBeUndefined();
  vi.mocked(complete).mockResolvedValue(
    '[00:00] 如果函数在闭区间上连续\n[00:05] 切线斜率等于两个端点连线的斜率'
  );
  const next = await proofreadTranscript(transcript.id);
  expect(next.text).toBe('[00:00] 如果函数在闭区间上连续\n[00:05] 切线斜率等于两个端点连线的斜率');
  expect(next.name).toBe('导入转写.txt');
  expect(next.sourceAssetId).toBeUndefined();
  expect(next.verified).toBe(false);
  expect(await restoreTrashItem('transcript:' + transcript.id)).toBe(true);
  const old = await db.lessonAssets.get(transcript.id);
  expect(old?.deletedAt).toBeUndefined();
  expect(old?.name).toBe('导入转写.txt（恢复）');
  expect(old?.text).toBe(original);
  expect(fetch).not.toHaveBeenCalled();
});
