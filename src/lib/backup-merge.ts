import { db } from './db';
import type { Expression, KnowledgeNote } from './types';

async function trace(title: string, entityId: string, detail: string) {
  await db.timelineEvents.add({
    type: 'custom', id: crypto.randomUUID(), entityId, title, detail, createdAt: Date.now()
  });
}

// Keep note IDs intact so links and proposal targets survive filename conflicts.
export async function mergeNotes(rows: unknown[]) {
  const paths = new Set((await db.knowledgeNotes.orderBy('path').keys()).map(k => String(k).toLowerCase()));
  for (const note of rows as KnowledgeNote[]) {
    const current = await db.knowledgeNotes.get(note.id);
    const base = note.path.replace(/\.md$/i, '');
    let path = current?.path ?? note.path;
    if (!current) {
      for (let n = 2; paths.has(path.toLowerCase()); n++) path = base + ' ' + n + '.md';
      if (path !== note.path) await trace('备份合并 · 笔记重名', note.id, note.path + ' → ' + path);
    }
    paths.add(path.toLowerCase());
    if (current?.userEdited && current.markdown !== note.markdown) {
      await trace('备份合并 · 已保留本机手写笔记', note.id, path);
      continue;
    }
    await db.knowledgeNotes.put({ ...note, path });
  }
}

function combine(first?: string, second?: string) {
  if (!first?.trim()) return second;
  if (!second?.trim() || first.split('\n').includes(second) || first === second) return first;
  return first + '\n' + second;
}

export async function mergeExpressions(rows: unknown[]) {
  for (const row of rows as (Expression & { textLower: string })[]) {
    const textLower = row.text.trim().toLowerCase();
    const prior = await db.expressions.where('textLower').equals(textLower).first();
    if (!prior) {
      await db.expressions.put({ ...row, textLower });
      continue;
    }
    if (prior.id !== row.id) await trace('备份合并 · 相同表达', prior.id, row.id + ' → ' + prior.id);
    await db.expressions.put({
      ...prior, meaning: combine(prior.meaning, row.meaning), example: combine(prior.example, row.example),
      deletedAt: prior.deletedAt && row.deletedAt ? Math.max(prior.deletedAt, row.deletedAt) : undefined,
      updatedAt: Math.max(prior.updatedAt, row.updatedAt)
    });
  }
}
