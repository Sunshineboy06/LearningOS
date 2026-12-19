import { createEmptyCard, fsrs } from 'ts-fsrs';
import { db } from './db';
import { ranked } from './dict/catalog';
import { exactEntry } from './dict';
import { dueCount } from './review';
import { nextUpdatedAt } from './sync-types';
import { localDate } from './study-utils';
import { sentenceAt } from './text';
import type { ExamTag, Rating, SavedWord, VocabPlan, VocabToday } from './types';
import { emitWordsChanged, publicWord, srsFromCard } from './words';

type Item = Omit<VocabToday['newWords'][number], 'entry'>;
export type StoredPlan = VocabPlan & {
  batch?: { day: string; items: Item[]; learned: string[] };
};
const id = 'daily';
function plan({tag,dailyNew,createdAt,updatedAt}: StoredPlan): VocabPlan {
  return {id,tag,dailyNew,createdAt,updatedAt};
}

export async function getVocabPlan() {
  const row = await db.vocabPlans.get(id);
  return row ? plan(row) : null;
}

export function setVocabPlan({tag,dailyNew}: {tag:ExamTag; dailyNew:number}) {
  if (!['zk','gk','cet4','cet6','ky','toefl','ielts','gre'].includes(tag) || !Number.isSafeInteger(dailyNew) || dailyNew < 1)
    throw new Error('请选择词库并填写正整数的新词数量');
  return db.transaction('rw',db.vocabPlans,async () => {
    const old = await db.vocabPlans.get(id);
    if (old && old.tag === tag && old.dailyNew === dailyNew) return plan(old);
    const row = {id,tag,dailyNew,createdAt:old?.createdAt ?? Date.now(),updatedAt:nextUpdatedAt(old?.updatedAt)};
    await db.vocabPlans.put(row);
    return row;
  });
}

async function examples(items: Item[]) {
  const missing = new Map(items.map(item => [item.word.toLowerCase(),item]));
  if (!missing.size) return;
  const read = new Set((await db.readingRecords.toArray()).filter(r=>r.words>0).map(r=>r.articleId));
  const rows = (await db.articleSummaries.toArray()).sort((a,b)=>b.updatedAt-a.updatedAt)
    .filter(a => !a.deletedAt && (a.progress > 0 || a.studyStatus === 'completed' || read.has(a.id)));
  for (const a of rows) {
    const body = await db.articles.get(a.id);
    for (const block of body?.blocks ?? []) {
      for (const match of block.text.matchAll(/[a-z]+(?:['’-][a-z]+)*/gi)) {
        const word = match[0].toLowerCase();
        const item = missing.get(word);
        if (!item) continue;
        item.example = {articleId:a.id, articleTitle:a.title, sentence:sentenceAt(block.text,match.index).trim()};
        missing.delete(word);
        if (!missing.size) return;
      }
    }
  }
}

async function issue(): Promise<StoredPlan | undefined> {
  for (;;) {
    const day = localDate();
    const row = await db.vocabPlans.get(id);
    if (!row || row.batch?.day === day) return row;
    const [choices, keys] = await Promise.all([ranked(row.tag), db.words.toCollection().primaryKeys()]);
    const used = new Set(keys);
    const previous = new Set(row.batch?.items.map(i=>i.word.toLowerCase()));
    const items: Item[] = [];
    // Offer fresh words before recycling yesterday's unfinished ones.
    for (const repeat of [false,true]) {
      for (const {word,lower} of choices) {
        if (items.length >= row.dailyNew) break;
        if (used.has(lower) || previous.has(lower) !== repeat) continue;
        items.push({word});
        used.add(lower);
      }
    }
    await examples(items);
    const saved = await db.transaction('rw',db.vocabPlans,db.words,async () => {
      const current = await db.vocabPlans.get(id);
      if (!current || current.updatedAt !== row.updatedAt || day !== localDate()) return;
      if ((await db.words.bulkGet(items.map(item=>item.word.toLowerCase()))).some(Boolean)) return;
      const next = {...row,batch:{day,items,learned:[]},updatedAt:nextUpdatedAt(row.updatedAt)};
      await db.vocabPlans.put(next);
      return next;
    });
    if (saved) return saved;
  }
}

export async function getVocabToday(): Promise<VocabToday> {
  const row = await issue();
  const items = row?.batch?.items ?? [];
  const learned = new Set(row?.batch?.learned);
  const saved = await db.words.bulkGet(items.map(item=>item.word.toLowerCase()));
  const remaining = items.filter((item,i)=>!saved[i] && !learned.has(item.word.toLowerCase()));
  const newWords = await Promise.all(remaining.map(async item=>({...item,entry:await exactEntry(item.word)})));
  return {plan:row ? plan(row) : null,newWords,learnedToday:learned.size,dueCount:await dueCount()};
}

export async function markNewWordLearned(word:string,rating:Rating): Promise<SavedWord> {
  if (![1,2,3,4].includes(rating)) throw new Error('请选择有效的熟练度');
  const key = word.trim().toLowerCase();
  const row = await db.vocabPlans.get(id);
  const item = row?.batch?.items.find(i=>i.word.toLowerCase()===key);
  if (!item || row?.batch?.day !== localDate()) throw new Error('请先刷新今日新词');
  const entry = await exactEntry(item.word);
  const result = await db.transaction('rw',db.vocabPlans,db.words,db.wordTombstones,async () => {
    const current = await db.vocabPlans.get(id);
    const batch = current?.batch;
    if (!current || !batch || batch.day !== localDate() || !batch.items.some(i=>i.word===item.word))
      throw new Error('今日计划有变化，请刷新后重试');
    const existing = await db.words.get(key);
    if (existing) return publicWord(existing);
    if (batch.learned.includes(key)) throw new Error('该词已从词本移除');
    const now = Date.now();
    const srs = srsFromCard(fsrs().next(createEmptyCard(now),now,rating).card);
    const saved = {word:key,entry,srs,savedAt:now,lastMarkedAt:now,memorized:true,memorizedAt:now,
      contexts:item.example ? [{...item.example,addedAt:now}] : []};
    const removed = await db.wordTombstones.get(key);
    await db.words.add({...saved,updatedAt:nextUpdatedAt(removed?.updatedAt)});
    if (removed) await db.wordTombstones.delete(key);
    batch.learned.push(key);
    await db.vocabPlans.put({...current,updatedAt:nextUpdatedAt(current.updatedAt)});
    return saved;
  });
  emitWordsChanged();
  return result;
}
