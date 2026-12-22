import { db } from '../db';
import { createArticle } from '../articles';
import { parseFile } from '../import';
import { active, sha256Hex } from '../study-utils';
import { attachExamMaterial } from '../exam-plans-store';
import { timelineChanged } from '../events';
import { StudyBrowserError, type StudyBrowserProposal, type StudyBrowserReceipt } from './session';

export async function save(
  file: File,
  proposal: StudyBrowserProposal,
  check: () => void
): Promise<StudyBrowserReceipt> {
  const { spaceId, planId, source, handle } = proposal;
  const digest = await sha256Hex(await file.arrayBuffer());
  const key = 'study-browser:' + spaceId + ':' + digest;
  check();
  const parsed = await parseFile(file, { spaceId }).catch(() => {
    throw new StudyBrowserError('format');
  });
  check();
  // Recheck ownership and deduplicate inside the same write transaction as the PDF and exam link.
  const result = await db.transaction(
    'rw',
    [
      db.spaces,
      db.examPlans,
      db.metadata,
      db.articles,
      db.articleSummaries,
      db.materialBlobs,
      db.materialPages,
      db.timelineEvents
    ],
    async () => {
      if (!active(await db.spaces.get(spaceId))) throw new StudyBrowserError('target');
      if (planId) {
        const plan = await db.examPlans.get(planId);
        if (!active(plan) || !plan.spaceIds.includes(spaceId)) throw new StudyBrowserError('target');
      }
      const prior = (await db.metadata.get(key))?.value;
      const existing = prior ? await db.articleSummaries.get(prior) : undefined;
      const reuse = active(existing) && existing.spaceId === spaceId;
      check();
      const article = reuse
        ? existing
        : await createArticle({ ...parsed.article, source, spaceId }, parsed.assets);
      if (!reuse) {
        await db.metadata.put({ key, value: article.id });
        await db.timelineEvents.add({
          id: crypto.randomUUID(),
          type: 'material_import',
          title: '导入材料：《' + article.title + '》',
          spaceId,
          articleId: article.id,
          entityId: article.id,
          createdAt: Date.now()
        });
      }
      if (planId) await attachExamMaterial(planId, article.id);
      check();
      return { id: article.id, reuse };
    }
  );
  if (!result.reuse) timelineChanged.emit();
  return {
    status: 'imported',
    articleId: result.id,
    handle,
    message: result.reuse ? '已复用课程中的相同文件。' : '已导入课程资料。'
  };
}
