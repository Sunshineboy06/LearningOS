import { db } from './db';
import { lessonsChanged, notesChanged, examplansChanged, trashChanged } from './events';
import type { TrashItem } from './types';

type Kind = 'lesson' | 'note' | 'exam_plan';
const stores = { lesson: db.lessons, note: db.knowledgeNotes, exam_plan: db.examPlans };
const signals = { lesson: lessonsChanged, note: notesChanged, exam_plan: examplansChanged };
export const lessonTables = [db.lessons, db.lessonAssets, db.lessonMarks, db.objects];

export function isStudyKind(value: string): value is Kind {
  return Object.hasOwn(stores, value);
}

export async function releaseObject(sha256: string) {
  const obj = await db.objects.get(sha256);
  if (!obj) return;
  if (obj.refCount <= 1) await db.objects.delete(sha256);
  else await db.objects.update(sha256, { refCount: obj.refCount - 1 });
}

type Operation = 'hide' | 'restore' | 'purge';
async function cascade(id: string, op: Operation, at: number) {
  const assets = db.lessonAssets.where('lessonId').equals(id);
  const marks = db.lessonMarks.where('lessonId').equals(id);
  if (op === 'purge') {
    for (const asset of await assets.toArray()) {
      await releaseObject(asset.sha256);
      if (asset.kind==='transcript') await db.trashItems.delete('transcript:'+asset.id);
    }
    await assets.delete();
    await marks.delete();
    await db.lessons.delete(id);
    return;
  }
  const deletedAt = op === 'hide' ? at : undefined;
  // Replaced transcripts have independent retention, even if their lesson is later restored.
  await assets.filter(a=>op==='hide' ? a.deletedAt===undefined : a.deletedAt===at).modify({ deletedAt });
  await marks.modify({ deletedAt });
  await db.lessons.update(id, { deletedAt, updatedAt: Date.now() });
}

// A course owns only lessons it actually hid. Separately trashed lectures stay independent.
export async function courseLessons(spaceId: string, op: Operation, at: number, ids: string[] = []) {
  if (op === 'hide') {
    ids = (await db.lessons.where('spaceId').equals(spaceId).toArray())
      .filter(l => l.deletedAt === undefined).map(l => l.id);
  }
  for (const id of ids) {
    const row = await db.lessons.get(id);
    if (row?.spaceId === spaceId && (op === 'hide' || row.deletedAt === at)) await cascade(id, op, at);
  }
  return ids;
}

export async function changeTrash(kind: Kind, id: string, op: Operation, item?: TrashItem, retention = 30) {
  const table = stores[kind];
  const result = await db.transaction('rw', [...lessonTables, db.spaces, db.knowledgeNotes, db.noteProposals, db.examPlans, db.examSheets, db.trashItems], async () => {
    if (kind==='lesson' && item?.id==='transcript:'+id && op!=='hide') {
      const asset=await db.lessonAssets.get(id);
      if (!asset || asset.kind!=='transcript' || asset.deletedAt!==item.deletedAt) return;
      if (op==='purge') {
        await db.lessonAssets.delete(id);
        await releaseObject(asset.sha256);
      } else {
        const parent=await db.lessons.get(asset.lessonId);
        if (!parent || parent.deletedAt!==undefined) return;
        const newer=await db.lessonAssets.where('lessonId').equals(parent.id)
          .and(a=>a.deletedAt===undefined && (asset.sourceAssetId
            ? a.sourceAssetId===asset.sourceAssetId
            : a.kind==='transcript' && !a.sourceAssetId && a.name===asset.name)).first();
        // Restoring an old version must not silently replace the current transcript.
        await db.lessonAssets.update(id,{deletedAt:undefined,updatedAt:Date.now(),
          ...(newer ? {sourceAssetId:undefined,name:asset.name+'（恢复）'} : {})});
      }
      await db.trashItems.delete(item.id);
      return item;
    }
    const row = await table.get(id);
    const at = item?.deletedAt ?? Date.now();
    if (!row || (op === 'hide' && row.deletedAt !== undefined)) return;
    const deletedAt = op === 'hide' ? at : undefined;
    if (kind === 'lesson') {
      if (op === 'restore' && 'spaceId' in row && row.spaceId) {
        const parent = await db.spaces.get(row.spaceId);
        if (!parent || parent.deletedAt !== undefined) return;
      }
      await cascade(id, op, at);
    } else if (op === 'purge') {
      if (kind === 'exam_plan') await db.examSheets.where('planId').equals(id).delete();
      if (kind === 'note') {
        await db.knowledgeNotes.filter(n => n.links.includes(id)).modify(n => { n.links = n.links.filter(x => x !== id); });
        await db.noteProposals.where('status').equals('pending').and(p => p.noteId === id || p.fromNoteId === id)
          .modify({ status: 'dismissed' });
      }
      await table.delete(id);
    } else await table.update(id, { deletedAt, updatedAt: Date.now() });
    if (op === 'hide') {
      const trash: TrashItem = {
        id: kind + ':' + id, entityId: id, entityType: kind,
        spaceId: 'spaceId' in row ? row.spaceId : undefined, title: row.title,
        deletedAt: at, expiresAt: at + retention * 86400000
      };
      await db.trashItems.put(trash);
      return trash;
    }
    if (item) await db.trashItems.delete(item.id);
    return item;
  });
  if (result) {
    signals[kind].emit();
    trashChanged.emit();
  }
  return result;
}
