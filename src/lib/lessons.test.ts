import { it, expect, vi } from 'vitest';
import { mockAI } from './study-fixture';
import { db } from './db';
import { listNotes, saveNote } from './notes';
import { captureDate, subtitles } from './lesson-media';
import { createLesson, getLessonAssetBlob, addLessonAssets, deleteLessonAsset, listLessonAssets, processLessonAsset,
  organizeLesson, confirmLessonNotes, createLessonMark, getCurrentLesson } from './lessons';

it('allocates lecture numbers atomically and deduplicates original files across courses', async () => {
  const lectures = await Promise.all([1,2].map(() => createLesson({ spaceId: 'a' })));
  expect(lectures.map(l => l.index).sort()).toEqual([1,2]);
  expect((await getCurrentLesson('a'))?.index).toBe(2);
  const b = await createLesson({ spaceId: 'b' });
  const file = new File(['abc'], '图.jpg', { type: 'image/jpeg', lastModified: 123 });
  const { added, duplicates } = await addLessonAssets(lectures[0].id, [file, file]);
  expect(duplicates[0]).toEqual(added[0]);
  expect(added[0].sha256).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  expect(added[0].takenAt).toBe(123);
  const other = (await addLessonAssets(b.id, [file])).added[0];
  expect((await db.objects.toArray()).map(o => o.refCount)).toEqual([2]);
  await deleteLessonAsset(added[0].id);
  expect((await db.objects.toArray())[0].refCount).toBe(1);
  expect(await (await getLessonAssetBlob(other.id))?.text()).toBe('abc');
  await deleteLessonAsset(other.id);
  expect(await db.objects.count()).toBe(0);
});

it('parses SRT/VTT and little endian EXIF DateTimeOriginal', () => {
  expect(subtitles('WEBVTT\n\n01:45.100 --> 01:46.000\nB\n\n1\n00:00:05,010 --> 00:00:06,000\n<b>A</b>')).toBe('[00:05] A\n[01:45] B');
  const bytes = new Uint8Array(76);
  bytes.set([255,216,255,225,0,72,69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,105,135,4,0,1,0,0,0,26]);
  bytes.set([1,0,3,144,2,0,20,0,0,0,44],38);
  bytes.set(new TextEncoder().encode('2026:11:25 12:34:56'),56);
  expect(captureDate(bytes.buffer)).toBe(new Date(2026,10,25,12,34,56).getTime());
});

it('keeps originals, offsets, local draft and confirmed hand edits separate', async () => {
  const { id } = await createLesson({ spaceId: 'math', title: '积分' });
  const { added } = await addLessonAssets(id, [new File(['picture'], 'a.png', { type: 'image/png' }), new File(['转写'], 'a.md')]);
  await expect(processLessonAsset(added[0].id)).rejects.toMatchObject({ code: 'no-key' });
  expect((await db.lessonAssets.get(added[0].id))?.processState).toBe('failed');
  mockAI('甲⟦?a|模糊⟧乙⟦?bc|遮挡⟧');
  const asset = await processLessonAsset(added[0].id);
  expect(asset.recognizedMarkdown).toBe('甲a乙bc');
  expect(asset.lowConfidence?.map(s => [s.start,s.end])).toEqual([[1,2],[3,5]]);
  expect(await (await getLessonAssetBlob(asset.id))?.text()).toBe('picture');
  localStorage.clear();
  await createLessonMark({ lessonId: id, kind: 'revisit', text: '换元' });
  const draft = await organizeLesson(id);
  for (const word of ['a⟦?⟧','bc⟦?⟧','转写','换元']) expect(draft).toContain(word);
  expect((await confirmLessonNotes(id,'已确认')).status).toBe('organized');
  const [note] = await listNotes({ lessonId: id });
  expect(note.path).toContain('第1讲 积分.md');
  await saveNote(note.id,{ markdown: '手写' });
  await confirmLessonNotes(id,'新内容');
  expect((await listNotes())[0].markdown).toMatch(/^手写[\s\S]+新内容/);
  expect(await listLessonAssets(id)).toHaveLength(2);
});

it('imports slides into the course once, merges the material and leaves recordings untouched', async () => {
  const {id} = await createLesson({spaceId:'course'});
  const importer = await import('./import');
  const { createArticle } = await import('./articles');
  const load = vi.spyOn(importer,'importFile').mockImplementation((_file, options) =>
    createArticle({ title:'教材',kind:'pdf',spaceId:options?.spaceId,blocks:[{type:'p',text:'课件正文'}] }));
  const pdf = new File(['example.pdf'],'a.pdf',{type:'application/pdf'});
  const recording = new File(['audio'],'a.mp3',{type:'audio/mpeg'});
  const {added} = await addLessonAssets(id,[pdf,pdf,recording]);
  expect(load).toHaveBeenCalledExactlyOnceWith(pdf,{spaceId:'course'});
  expect((await organizeLesson(id))).toContain('课件正文');
  expect((await processLessonAsset(added[1].id)).processState).toBe('none');
  expect(fetch).not.toHaveBeenCalled();
});

it('keeps uncertainty markers in streamed drafts if the model omits them', async () => {
  const {id} = await createLesson({spaceId:'course'});
  const {added} = await addLessonAssets(id,[new File(['board'],'b.jpg')]);
  mockAI('⟦?x|模糊⟧');
  await processLessonAsset(added[0].id);
  mockAI('识别结果');
  const deltas: string[] = [];
  const draft = await organizeLesson(id,{onDelta: (_delta, full) => deltas.push(full)});
  expect(draft).toContain('x⟦?⟧');
  expect(deltas.at(-1)).toBe(draft);
  expect((await db.lessons.get(id))?.notesMarkdown).toBeUndefined();
});
