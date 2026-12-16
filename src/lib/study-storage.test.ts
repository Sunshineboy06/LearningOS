import { expect, it } from 'vitest';
import { seedCourses } from './study-fixture';
import { db } from './db';
import { createSpace, deleteSpace, restoreSpace } from './spaces';
import { createLesson, deleteLesson, listLessons, addLessonAssets, createLessonMark, getLessonAssetBlob, listLessonMarks } from './lessons';
import { createNote, deleteNote, getNote } from './notes';
import { createInquiry } from './inquiries';
import { createExamPlan, deleteExamPlan, getExamPlan } from './exam-plans';
import { exportBackupJson, importBackupJson, createLocalBackupSnapshot, restoreBackupSnapshot } from './backup';
import { listTrashItems, restoreTrashItem, purgeTrashItem } from './trash';
import { globalSearch } from './search';

it('round trips objects with JSON and snapshots, and accepts pre-v8 backups', async () => {
  const l = await createLesson({spaceId:'s'});
  const {added} = await addLessonAssets(l.id,[new File(['原始字幕'],'a.txt')]);
  const backup = await exportBackupJson({ includeBlobs:true });
  expect(backup.counts.objects).toBe(1);
  expect(backup.counts.speakingReviews).toBe(0);
  await db.objects.clear();
  await importBackupJson(backup.json);
  expect(await (await getLessonAssetBlob(added[0].id))?.text()).toBe('原始字幕');
  const snapshot = await createLocalBackupSnapshot('测试',{includeBlobs:true});
  await db.lessonAssets.clear();
  await db.objects.clear();
  await restoreBackupSnapshot(snapshot.id);
  expect(await (await getLessonAssetBlob(added[0].id))?.text()).toBe('原始字幕');
  const old = JSON.parse(backup.json);
  old.schemaVersion = 7;
  for (const name of Object.keys(old.tables).slice(Object.keys(old.tables).indexOf('lessons'))) {
    delete old.tables[name];
    delete old.counts[name];
  }
  await importBackupJson(JSON.stringify(old),{mode:'replace'});
  expect(await listLessons()).toHaveLength(1);
});

it('repairs an omitted original for every lesson on re-upload', async () => {
  const file = new File(['photo'], 'photo.jpg');
  const a = await createLesson({ spaceId:'a' });
  const b = await createLesson({ spaceId:'b' });
  await addLessonAssets(a.id,[file]);
  const other = (await addLessonAssets(b.id,[file])).added[0];
  const light = await exportBackupJson({ includeBlobs:false });
  await db.objects.clear();
  await importBackupJson(light.json,{mode:'replace'});
  expect((await addLessonAssets(a.id,[file])).duplicates).toHaveLength(1);
  expect(await (await getLessonAssetBlob(other.id))?.text()).toBe('photo');
  expect((await db.objects.get(other.sha256))?.refCount).toBe(2);
});

it('restores only the lessons trashed with a course, and releases bytes on purge', async () => {
  const spaceId = (await createSpace({name:'几何'})).id;
  const {id} = await createLesson({spaceId});
  const {added} = await addLessonAssets(id,[new File(['abc'],'a.txt')]);
  await createLessonMark({lessonId:id,kind:'important',text:'曲率'});
  await deleteLesson(id);
  expect(await listLessonMarks()).toEqual([]);
  expect(await getLessonAssetBlob(added[0].id)).toBeUndefined();
  expect((await createLesson({spaceId})).index).toBe(2);
  await deleteSpace(spaceId);
  expect(await listLessons()).toEqual([]);
  const trash = await listTrashItems();
  await restoreTrashItem(trash.find(t=>t.entityId === spaceId)!.id);
  expect(await listLessons()).toHaveLength(1);
  await restoreTrashItem(trash.find(t=>t.entityId === id)!.id);
  expect(await listLessonMarks()).toHaveLength(1);
  expect(await (await getLessonAssetBlob(added[0].id))?.text()).toBe('abc');
  await deleteSpace(spaceId);
  await restoreSpace(spaceId);
  expect(await listLessons(spaceId)).toHaveLength(2);
  expect(await listLessonMarks()).toHaveLength(1);
  await deleteLesson(id);
  await purgeTrashItem((await listTrashItems())[0].id);
  expect(await db.objects.count()).toBe(0);
});

it('indexes lessons, notes and questions and restores notes and plans', async () => {
  await seedCourses('s');
  const l = await createLesson({spaceId:'s',title:'曲率'});
  const n = await createNote({layer:'knowledge',title:'曲率',markdown:'曲率'});
  const p = await createExamPlan({spaceIds:['s'],title:'期末',date:'2030-01-01'});
  const q = await createInquiry({source:'manual',text:'曲率是什么'});
  const hits = (await globalSearch({query:'曲率'})).hits;
  expect(hits.map(h=>h.route)).toEqual(expect.arrayContaining([
    '/spaces/s?tab=lessons&lesson=' + l.id, '/footprints/notes/' + n.id, '/footprints?inquiry=' + q.id]));
  await deleteNote(n.id);
  await deleteExamPlan(p.id);
  expect(await getNote(n.id)).toBeUndefined();
  expect(await getExamPlan(p.id)).toBeUndefined();
  for (const item of await listTrashItems()) await restoreTrashItem(item.id);
  expect(await getNote(n.id)).toBeTruthy();
  expect(await getExamPlan(p.id)).toBeTruthy();
});