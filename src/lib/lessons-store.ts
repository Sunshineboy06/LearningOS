import { lessonsChanged as changed } from './events';
import type { CreateLessonInput, UpdateLessonPatch, AddLessonAssetsResult, UpdateLessonAssetPatch, OrganizeLessonOptions, CreateLessonMarkInput, ListLessonMarksFilter } from './lessons';
import type {
  Lesson,
  LessonAsset,
  LessonAssetKind,
  LessonMark
} from './types';
import { active, findActive, patchActive, localDate, sha256Hex } from './study-utils';
import { ask, compose, imageUrl } from './study-ai';
import { reviewTextLocally } from './ai-review';
import { captureDate, recognition, rebaseSpans, subtitles } from './lesson-media';
import { changeTrash, releaseObject } from './study-trash';
import { db, storeBinary } from './db';
import { recordTimelineEvent } from './timeline';

/** Lessons of a course, newest first (by date, then index). */
export async function listLessons(spaceId?: string): Promise<Lesson[]> {
  return (await (spaceId ? db.lessons.where('spaceId').equals(spaceId) : db.lessons.toCollection()).toArray())
    .filter(active)
    .sort((a, b) => b.date.localeCompare(a.date) || b.index - a.index);
}

export async function getLesson(id: string): Promise<Lesson | undefined> {
  return findActive(db.lessons, id);
}

/** Creates the next lecture of the course; index = max existing + 1, title defaults to 「第 N 讲」. */
export async function createLesson(input: CreateLessonInput): Promise<Lesson> {
  const lesson = await db.transaction('rw', db.lessons, db.metadata, async () => {
    const key = 'lesson-index:' + input.spaceId;
    const latest = await db.lessons.where('[spaceId+index]').between([input.spaceId, 0], [input.spaceId, Infinity]).last();
    const index = Math.max(Number((await db.metadata.get(key))?.value ?? 0), latest?.index ?? 0) + 1;
    await db.metadata.put({ key, value: String(index) });
    const now = Date.now();
    const row: Lesson = {
      id: crypto.randomUUID(),
      spaceId: input.spaceId,
      title: input.title?.trim() || `第 ${index} 讲`,
      index,
      date: input.date ?? localDate(),
      status: input.status ?? 'live',
      articleIds: [...(input.articleIds ?? [])],
      createdAt: now,
      updatedAt: now
    };
    await db.lessons.add(row);
    return row;
  });
  await recordTimelineEvent({ type: 'lesson_created', title: lesson.title, spaceId: lesson.spaceId, entityId: lesson.id });
  changed.emit();
  return lesson;
}

export async function updateLesson(id: string, patch: UpdateLessonPatch): Promise<Lesson | undefined> {
  if (patch.articleIds) patch = { ...patch, articleIds: [...patch.articleIds] };
  const next = await patchActive(db.lessons, id, { ...patch, updatedAt: Date.now() });
  if (next) changed.emit();
  return next;
}

/** Moves the lesson to the trash; assets and marks follow it. */
export async function deleteLesson(id: string): Promise<void> {
  await changeTrash('lesson', id, 'hide');
}

/** Today's live lesson of the course, if one exists. */
export async function getCurrentLesson(spaceId: string): Promise<Lesson | undefined> {
  const today = localDate();
  return (await listLessons(spaceId)).find((l) => l.date === today && l.status === 'live');
}

function guessKind(file: File): LessonAssetKind {
  if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic)$/i.test(file.name)) return 'board';
  if (file.type.startsWith('audio/') || /\.(wav|mp3|m4a|ogg)$/i.test(file.name)) return 'audio';
  if (/\.(txt|srt|vtt|md)$/i.test(file.name)) return 'transcript';
  if (/\.(pptx|docx|pdf)$/i.test(file.name)) return 'slides';
  return 'file';
}

/** Stores dropped files (board photos, recordings, transcripts, slides). Deduplicated by SHA-256. */
export async function addLessonAssets(lessonId: string, files: File[]): Promise<AddLessonAssetsResult> {
  const lesson = await getLesson(lessonId);
  if (!lesson) throw new Error('找不到这节课');
  const { spaceId } = lesson;
  const result: AddLessonAssetsResult = { added: [], duplicates: [] };
  const failures: string[] = [];
  for (const file of files) {
    try {
      await storeFile(file);
    } catch (error) {
      failures.push(file.name + '（' + (error instanceof Error ? error.message : '读取失败') + '）');
    }
  }
  if (failures.length) {
    throw new Error(`已保存 ${result.added.length} 份，重复 ${result.duplicates.length} 份，失败 ${failures.length} 份。${failures.join('、')}`);
  }
  return result;

  async function storeFile(file: File) {
    const blob = await file.arrayBuffer();
    const sha256 = await sha256Hex(blob);
    const kind = guessKind(file);
    const existing = () => db.lessonAssets.where('sha256').equals(sha256)
      .and(a => active(a) && a.lessonId === lessonId).first();
    const duplicate = await existing();
    if (duplicate) {
      // A portable backup may contain only metadata. Re-dropping the original repairs all references.
      const restored = await db.transaction('rw', db.objects, db.lessonAssets, async () => {
        if (await db.objects.where('sha256').equals(sha256).count()) return false;
        const refCount = await db.lessonAssets.where('sha256').equals(sha256).count();
        if (!refCount) return false;
        await db.objects.add({ sha256, blob: storeBinary(blob), mime: duplicate.mime, size: blob.byteLength, refCount });
        return true;
      });
      if (restored) changed.emit();
      result.duplicates.push(duplicate);
      return;
    }
    const raw = kind === 'transcript' ? (await import('./import/text-file')).decodeText(new Uint8Array(blob)) : undefined;
    const text = raw && /\.(srt|vtt)$/i.test(file.name) ? subtitles(raw) : raw;
    const article = kind === 'slides' ? await (await import('./import')).importFile(file, { spaceId }) : null;
    const now = Date.now();
    const asset: LessonAsset = {
      id: crypto.randomUUID(), lessonId, spaceId, kind, name: file.name,
      mime: file.type || (kind === 'board' ? 'image/jpeg' : 'application/octet-stream'),
      size: blob.byteLength, sha256, takenAt: captureDate(blob) ?? file.lastModified, text,
      processState: 'none', verified: false, createdAt: now, updatedAt: now
    };
    await db.transaction('rw', db.lessons, db.objects, db.lessonAssets, async () => {
      const current = await getLesson(lessonId);
      if (!current) throw new Error('课堂已删除');
      const repeated = await existing();
      if (repeated) {
        result.duplicates.push(repeated);
        return;
      }
      const obj = await db.objects.get(sha256);
      if (obj) await db.objects.update(sha256, { refCount: obj.refCount + 1 });
      else {
        const refs = await db.lessonAssets.where('sha256').equals(sha256).count();
        await db.objects.add({ sha256, blob: storeBinary(blob), size: asset.size, mime: asset.mime, refCount: refs + 1 });
      }
      await db.lessonAssets.add(asset);
      await db.lessons.update(lessonId, {
        articleIds: article ? [...new Set([...current.articleIds, article.id])] : current.articleIds,
        updatedAt: now
      });
      result.added.push(asset);
    });
    changed.emit();
  }
}

/** Assets of a lesson; board photos ordered by takenAt. */
export async function listLessonAssets(lessonId: string): Promise<LessonAsset[]> {
  return (await db.lessonAssets.where('lessonId').equals(lessonId).toArray()).filter(active)
    .sort((a, b) => (a.takenAt ?? a.createdAt) - (b.takenAt ?? b.createdAt));
}

/** The original bytes (never modified). */
export async function getLessonAssetBlob(assetId: string): Promise<Blob | undefined> {
  const asset = await findActive(db.lessonAssets, assetId);
  if (!asset) return;
  const obj = await db.objects.get(asset.sha256);
  if (!obj) return;
  const data = obj.blob instanceof ArrayBuffer ? obj.blob :
    await (await import('./storage/binary')).resolveBinary('objects',asset.sha256,obj.blob);
  return new Blob([data], { type: asset.mime });
}

export async function updateLessonAsset(id: string, patch: UpdateLessonAssetPatch): Promise<LessonAsset | undefined> {
  if (patch.lowConfidence) patch = { ...patch, lowConfidence: patch.lowConfidence.map(s => ({ ...s })) };
  const next = await db.transaction('rw', db.lessonAssets, async () => {
    const asset = await findActive(db.lessonAssets, id);
    if (!asset) return;
    const changes = { ...patch, updatedAt: Date.now() };
    if (!patch.verified && !asset.verified && asset.lowConfidence?.length && !patch.lowConfidence?.length) {
      const before = asset.recognizedMarkdown ?? '';
      changes.lowConfidence = rebaseSpans(before, patch.recognizedMarkdown ?? before, asset.lowConfidence);
    }
    await db.lessonAssets.put({ ...asset, ...changes });
    return { ...asset, ...changes };
  });
  if (next) changed.emit();
  return next;
}

export async function deleteLessonAsset(id: string): Promise<void> {
  await db.transaction('rw', db.objects, db.lessonAssets, async () => {
    const asset = await findActive(db.lessonAssets, id);
    if (!asset) return;
    await db.lessonAssets.delete(id);
    await releaseObject(asset.sha256);
  });
  changed.emit();
}

/**
 * Recognises a board photo into Markdown + LaTeX (AI vision model, on demand) or tidies a
 * transcript. Marks low-confidence spans; never invents missing steps.
 */
export async function processLessonAsset(assetId: string, signal?: AbortSignal): Promise<LessonAsset> {
  signal?.throwIfAborted();
  const asset = await findActive(db.lessonAssets, assetId);
  if (!asset) throw new Error('找不到这份资料');
  async function set(patch: Partial<LessonAsset>) {
    const next = await patchActive(db.lessonAssets, assetId, { ...patch, updatedAt: Date.now() });
    if (!next) throw new Error('资料已删除');
    changed.emit();
    return next;
  }
  if (asset.kind === 'audio') return set({ processState: 'none', processError: '尚未支持本地语音转写，请导入字幕或转写文件' });
  if (!['board', 'photo', 'transcript'].includes(asset.kind) || asset.verified) return asset;
  await set({ processState: 'queued', processError: undefined });
  try {
    await set({ processState: 'processing' });
    if (asset.kind === 'transcript') {
      const text = asset.text?.replace(/(^|\s)(?:嗯+|呃+)[，, ]*/gm, '$1').replace(/\n+/g, '\n\n');
      return await set({ processState: 'done', text });
    }
    const blob = await getLessonAssetBlob(assetId);
    if (!blob) throw new Error('缺少原图，请恢复含附件的备份');
    const result = await ask('strong', 'lesson',
      '逐行识别板书为 Markdown 和 LaTeX，保留图表说明。看不清处必须写成 ⟦?原文猜测|说明⟧，最后一个竖线分隔说明，说明中不要用竖线。禁止自行补全。',
      asset.name, { signal, spaceId: asset.spaceId }, [await imageUrl(blob)]);
    const latest = await findActive(db.lessonAssets, assetId);
    if (latest?.verified || latest?.recognizedMarkdown !== asset.recognizedMarkdown) return await set({ processState: 'done' });
    return await set({ ...recognition(reviewTextLocally(result.text).text), processState: 'done' });
  } catch (error) {
    await set({ processState: 'failed', processError: error instanceof Error ? error.message : '识别失败' });
    throw error;
  }
}

/**
 * Merges board recognitions, transcript, slides, in-class questions and marks into a draft
 * (lesson.draftMarkdown). Returns the draft. Never touches notesMarkdown.
 */
export async function organizeLesson(lessonId: string, opts: OrganizeLessonOptions = {}): Promise<string> {
  opts.signal?.throwIfAborted();
  const lesson = await getLesson(lessonId);
  if (!lesson) throw new Error('找不到这节课');
  const parts = ['# ' + lesson.title];
  const assets = await listLessonAssets(lessonId);
  const uncertain: string[] = [];
  for (const asset of assets) {
    if (asset.recognizedMarkdown !== undefined) {
      let board = asset.recognizedMarkdown;
      if (!asset.verified) for (const span of [...(asset.lowConfidence ?? [])].reverse()) {
        uncertain.push(board.slice(span.start, span.end) + '⟦?⟧');
        board = board.slice(0, span.end) + '⟦?⟧' + board.slice(span.end);
      }
      parts.push('## 板书 · ' + asset.name, board);
    }
  }
  for (const asset of assets) {
    if (asset.text) parts.push('## 转写摘录 · ' + asset.name, asset.text);
  }
  for (const article of await db.articles.bulkGet(lesson.articleIds)) {
    if (article) parts.push('## 课件', ...article.blocks.map(b => b.text));
  }
  const questions = await db.inquiries.where('lessonId').equals(lessonId).and(active).sortBy('createdAt');
  if (questions.length) parts.push('## 课上问题');
  for (const q of questions) {
    parts.push('- ' + q.text);
    if (!q.sessionId || !q.messageId) continue;
    const messages = await db.chatMessages.where('sessionId').equals(q.sessionId).sortBy('createdAt');
    const idx = messages.findIndex(m => m.id === q.messageId);
    const answer = idx >= 0 && messages[idx + 1];
    if (answer && answer.role === 'assistant') parts.push('回答摘录 · ' + answer.content.slice(0, 800));
  }
  const marks = await listLessonMarks({ lessonId });
  if (marks.length) parts.push('## 课上标记', ...marks.map(m => '- ' + m.text));
  let draft = await compose('strong', 'lesson', '整理为中文课堂笔记 Markdown，保留公式、出处和每处 ⟦?⟧ 标记，缺失推导请注明。',
    parts.join('\n\n'), { ...opts, spaceId: lesson.spaceId });
  if ((draft.match(/⟦\?⟧/g)?.length ?? 0) < uncertain.length) {
    const delta = '\n\n## 待校对\n\n' + uncertain.join('\n\n');
    draft += delta;
    opts.onDelta?.(delta, draft);
  }
  await updateLesson(lessonId, { draftMarkdown: draft });
  return draft;
}

/** The user accepts the (edited) notes: sets notesMarkdown and status 'organized'. */
export async function confirmLessonNotes(lessonId: string, markdown: string): Promise<Lesson> {
  const { confirmKnowledge } = await import('./note-storage');
  const next = await confirmKnowledge(lessonId, markdown);
  await recordTimelineEvent({ type: 'lesson_organized', title: next.title, spaceId: next.spaceId, entityId: lessonId });
  changed.emit();
  return next;
}

export async function createLessonMark(input: CreateLessonMarkInput): Promise<LessonMark> {
  const lesson = await getLesson(input.lessonId);
  if (!lesson) throw new Error('找不到这节课');
  const now = Date.now();
  const mark: LessonMark = {
    id: crypto.randomUUID(),
    spaceId: lesson.spaceId,
    resolved: false,
    createdAt: now,
    updatedAt: now,
    ...input
  };
  await db.lessonMarks.add(mark);
  changed.emit();
  return mark;
}

export async function listLessonMarks(filter: ListLessonMarksFilter = {}): Promise<LessonMark[]> {
  return (await db.lessonMarks.toArray()).filter(active)
    .filter((m) => (!filter.lessonId || m.lessonId === filter.lessonId) &&
      (!filter.spaceId || m.spaceId === filter.spaceId) &&
      (filter.resolved === undefined || m.resolved === filter.resolved))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function updateLessonMark(
  id: string,
  patch: Partial<Pick<LessonMark, 'text' | 'kind' | 'resolved'>>
): Promise<LessonMark | undefined> {
  const next = await patchActive(db.lessonMarks, id, { ...patch, updatedAt: Date.now() });
  if (next) changed.emit();
  return next;
}

export async function deleteLessonMark(id: string): Promise<void> {
  await db.lessonMarks.delete(id);
  changed.emit();
}
