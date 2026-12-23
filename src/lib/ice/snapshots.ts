import { db } from '../db';
import { notesChanged } from '../events';
import { emitArticlesChanged } from '../articles';
import type { Article, ArticleSummary, Block, KnowledgeNote } from '../types';

const PREFIX = 'ice-undo:';
const MAX_SNAPSHOTS = 40;

interface SnapshotRecord {
  token: string;
  target: 'note' | 'article';
  id: string;
  title: string;
  createdAt: number;
  note?: KnowledgeNote;
  summary?: ArticleSummary;
  blocks?: Block[];
}

async function putSnapshot(record: Omit<SnapshotRecord, 'token' | 'createdAt'>): Promise<string> {
  const token = crypto.randomUUID();
  const value: SnapshotRecord = { ...record, token, createdAt: Date.now() };
  await db.metadata.put({ key: PREFIX + token, value: JSON.stringify(value) });
  const rows = await db.metadata.where('key').startsWith(PREFIX).toArray();
  if (rows.length > MAX_SNAPSHOTS) {
    const parsed: SnapshotRecord[] = [];
    for (const row of rows) {
      try {
        const item = JSON.parse(row.value ?? '') as SnapshotRecord;
        if (item?.token) parsed.push(item);
      } catch {
        // Ignore malformed snapshot rows during pruning.
      }
    }
    parsed.sort((a, b) => a.createdAt - b.createdAt);
    const excess = parsed.slice(0, Math.max(0, parsed.length - MAX_SNAPSHOTS));
    if (excess.length) await db.metadata.bulkDelete(excess.map((item) => PREFIX + item.token));
  }
  return token;
}

export function saveNoteSnapshot(note: KnowledgeNote): Promise<string> {
  return putSnapshot({ target: 'note', id: note.id, title: note.title, note: { ...note } });
}

export function saveArticleSnapshot(article: Article): Promise<string> {
  const { blocks, ...summary } = article;
  return putSnapshot({
    target: 'article',
    id: article.id,
    title: article.title,
    summary: { ...summary },
    blocks: blocks.map((block) => ({ ...block }))
  });
}

export async function undoSnapshot(token: string): Promise<{ target: 'note' | 'article'; id: string; title: string } | null> {
  if (!/^[a-f0-9-]{8,64}$/i.test(token)) return null;
  const key = PREFIX + token;
  const row = await db.metadata.get(key);
  if (!row?.value) return null;
  let record: SnapshotRecord;
  try {
    record = JSON.parse(row.value) as SnapshotRecord;
  } catch {
    return null;
  }
  if (record.target === 'note' && record.note) {
    await db.transaction('rw', [db.knowledgeNotes, db.metadata], async () => {
      await db.knowledgeNotes.put({ ...record.note!, updatedAt: Date.now() });
      await db.metadata.delete(key);
    });
    notesChanged.emit();
    return { target: 'note', id: record.id, title: record.title };
  }
  if (record.target === 'article' && record.summary) {
    await db.transaction('rw', [db.articleSummaries, db.articles, db.metadata], async () => {
      await db.articleSummaries.put({ ...record.summary!, updatedAt: Date.now() });
      await db.articles.put({ id: record.id, blocks: (record.blocks ?? []).map((block) => ({ ...block })) });
      await db.metadata.delete(key);
    });
    emitArticlesChanged();
    return { target: 'article', id: record.id, title: record.title };
  }
  return null;
}