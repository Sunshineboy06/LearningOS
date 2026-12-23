<script lang="ts">
  import {
    getArticle,
    getEnglishCoachSession,
    getExamPlan,
    getFlashcard,
    getLesson,
    getNote,
    listExamSheets,
    listQuestions,
    listStudyTasks
  } from '../../lib';
  import { openEnglishCoachHandoff } from '../english/coach/handoff';
  import Icon, { type IconName } from '../Icon.svelte';
  import type { PracticeStudyResult, StudyResult } from './contract';
  import { isDisplayableResult, resultText, shortText } from './toolEvents';

  type CoachHandoffResult = Extract<StudyResult, { kind: 'coach_handoff' }>;
  type StudyTaskResult = Extract<StudyResult, { kind: 'study_task' }>;
  type WebExcerptResult = Extract<StudyResult, { kind: 'web_excerpt' }>;
  type EvidenceRef = NonNullable<Extract<StudyResult, { kind: 'evidence' }>['refs']>[number];

  interface Props {
    results?: StudyResult[];
    /** Older assistant messages only stored a sheet id; render it once, never beside a matching result. */
    examSheetId?: string;
    spaceId?: string;
    examPlanId?: string;
    lessonId?: string;
    /** Current companion chat session, used to build a return route for Coach handoffs. */
    sessionId?: string;
    onOpenOutline?: (id: string) => void;
    onOpenPractice?: (target: { planId: string; questionIds: string[]; label?: string }) => void;
    /** Ask the companion to continue with saving this local-only web excerpt (user still confirms). */
    onAskExcerpt?: (result: WebExcerptResult) => void;
  }

  let {
    results = [],
    examSheetId,
    spaceId,
    examPlanId,
    lessonId,
    sessionId,
    onOpenOutline,
    onOpenPractice,
    onAskExcerpt
  }: Props = $props();

  type CardKind = 'note' | 'card' | 'outline' | 'article' | 'wrong' | 'practice' | 'coach_handoff' | 'study_task' | 'web_excerpt';

  interface ResultCard {
    key: string;
    kind: CardKind;
    id: string;
    label: string;
    result?: StudyResult;
    legacy?: boolean;
  }

  interface EvidenceLine {
    key: string;
    label: string;
    refs: EvidenceRef[];
  }

  const KIND_LABEL: Record<CardKind, string> = {
    note: '笔记',
    card: '闪卡',
    outline: '考点梳理',
    article: '资料',
    wrong: '错题',
    practice: '题组',
    coach_handoff: '英语精读',
    study_task: '学习任务',
    web_excerpt: '网页摘录'
  };

  const ACTION_LABEL: Record<CardKind, string> = {
    note: '打开笔记',
    card: '打开闪卡',
    outline: '查看这版考点梳理',
    article: '打开资料',
    wrong: '打开错题本',
    practice: '开始练习',
    coach_handoff: '进入 Coach 任务',
    study_task: '查看计划',
    web_excerpt: '复制摘录'
  };

  const KIND_ICON: Record<CardKind, IconName> = {
    note: 'note',
    card: 'bookmark',
    outline: 'brain',
    article: 'note',
    wrong: 'review',
    practice: 'review',
    coach_handoff: 'english',
    study_task: 'calendar',
    web_excerpt: 'compass'
  };

  let cards = $derived.by(() => {
    const out: ResultCard[] = [];
    const evidence: EvidenceLine[] = [];
    const seen = new Set<string>();
    for (const candidate of results ?? []) {
      if (!isDisplayableResult(candidate)) continue;
      const raw = candidate;
      if (raw.kind === 'evidence') {
        const label = resultText(raw);
        const key = `evidence:${raw.count}:${label}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const refs = Array.isArray(raw.refs)
          ? raw.refs.filter(
              (ref): ref is EvidenceRef =>
                Boolean(ref) &&
                typeof ref === 'object' &&
                typeof ref.id === 'string' && ref.id.trim().length > 0 &&
                typeof ref.label === 'string' &&
                ['note', 'article', 'lesson', 'inquiry', 'web_page'].includes(ref.kind)
            )
          : [];
        evidence.push({ key, label, refs });
        continue;
      }
      if (raw.kind === 'practice') {
        const ids = raw.questionIds.filter((id) => typeof id === 'string' && id.trim().length > 0);
        const key = `practice:${raw.planId}:${ids.join(',')}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          key,
          kind: 'practice',
          id: raw.planId,
          label: resultText(raw),
          result: raw
        });
        continue;
      }
      if (raw.kind === 'coach_handoff') {
        const key = `coach:${raw.sessionId}:${raw.materialId}:${raw.taskId ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, kind: 'coach_handoff', id: raw.sessionId, label: resultText(raw), result: raw });
        continue;
      }
      if (raw.kind === 'study_task') {
        const key = `task:${raw.id}:${raw.action ?? 'created'}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, kind: 'study_task', id: raw.id, label: resultText(raw), result: raw });
        continue;
      }
      if (raw.kind === 'web_excerpt') {
        const key = `web:${raw.pageId}:${raw.handle}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ key, kind: 'web_excerpt', id: raw.id, label: resultText(raw), result: raw });
        continue;
      }
      const key = `${raw.kind}:${raw.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        key,
        kind: raw.kind,
        id: raw.id,
        label: resultText(raw),
        result: raw
      });
    }
    if (examSheetId && !seen.has(`outline:${examSheetId}`)) {
      out.push({
        key: `outline:${examSheetId}`,
        kind: 'outline',
        id: examSheetId,
        label: '考点梳理',
        legacy: true
      });
    }
    return { out, evidence };
  });

  let busyKey = $state('');
  let copiedKey = $state('');
  let errors = $state<Record<string, string>>({});

  function setError(key: string, message: string) {
    errors = { ...errors, [key]: message };
  }

  function clearError(key: string) {
    if (!(key in errors)) return;
    const next = { ...errors };
    delete next[key];
    errors = next;
  }

  function coachReturnTo(result: CoachHandoffResult): { hash: string; label: string } | undefined {
    const rc = result.returnContext;
    const rawRoute = rc?.route?.trim();
    const sid = rc?.sessionId ?? sessionId ?? '';
    const lid = rc?.lessonId ?? lessonId;
    const eid = rc?.examPlanId ?? examPlanId;
    const spid = rc?.spaceId ?? spaceId;
    let hash = '';
    // Prefer explicit lesson/exam routes with the chat session so the original conversation reopens.
    if (lid) hash = `#/lessons/${encodeURIComponent(lid)}${sid ? `?chat=${encodeURIComponent(sid)}` : ''}`;
    else if (eid) hash = `#/exam/${encodeURIComponent(eid)}${sid ? `?chat=${encodeURIComponent(sid)}` : ''}`;
    else if (rawRoute && (rawRoute.startsWith('#/') || rawRoute.startsWith('/'))) {
      hash = rawRoute.startsWith('#') ? rawRoute : `#${rawRoute}`;
    } else if (spid) hash = `#/spaces/${encodeURIComponent(spid)}`;
    if (!hash) return undefined;
    const rawLabel = shortText(rc?.label, 24);
    const label = rawLabel ? (rawLabel.includes('返回') ? rawLabel : `← 返回${rawLabel}`) : (examPlanId || rc?.examPlanId ? '← 返回备考' : lessonId || rc?.lessonId ? '← 返回课堂' : '← 返回原页面');
    return { hash, label };
  }

  async function openCard(item: ResultCard) {
    if (busyKey) return;
    clearError(item.key);
    busyKey = item.key;
    try {
      if (item.kind === 'note') {
        const note = await getNote(item.id).catch(() => undefined);
        if (!note || (note as { deletedAt?: number }).deletedAt !== undefined) {
          setError(item.key, '这条笔记已被删除或不存在，无法打开。');
          return;
        }
        location.hash = `#/footprints?tab=notes&note=${encodeURIComponent(item.id)}`;
        return;
      }
      if (item.kind === 'article') {
        const article = await getArticle(item.id).catch(() => undefined);
        if (!article || article.deletedAt !== undefined) {
          setError(item.key, '这份资料已被删除或不存在，无法打开。');
          return;
        }
        location.hash = `#/read/${encodeURIComponent(item.id)}`;
        return;
      }
      if (item.kind === 'wrong') {
        const wrong = item.result?.kind === 'wrong' ? item.result : undefined;
        const sid = wrong?.spaceId || spaceId;
        if (!sid) {
          setError(item.key, '无法确定这道错题所属课程，请到课程页查看。');
          return;
        }
        location.hash = `#/spaces/${encodeURIComponent(sid)}?tab=wrongs&wrong=${encodeURIComponent(item.id)}`;
        return;
      }
      if (item.kind === 'card') {
        const card = await getFlashcard(item.id).catch(() => undefined);
        if (!card || card.deletedAt !== undefined) {
          setError(item.key, '这张闪卡已被删除或不存在，无法打开。');
          return;
        }
        const space = card.spaceId || spaceId;
        location.hash = `#/review?tab=cards&card=${encodeURIComponent(item.id)}${space ? `&space=${encodeURIComponent(space)}` : ''}`;
        return;
      }
      if (item.kind === 'outline') {
        if (examPlanId) {
          const sheets = await listExamSheets(examPlanId).catch(() => undefined);
          if (!sheets || !sheets.some((sheet) => sheet.id === item.id && sheet.kind === 'outline')) {
            setError(item.key, '这版考点梳理已被删除或不存在，无法打开。');
            return;
          }
        }
        if (!onOpenOutline) {
          setError(item.key, '当前页面无法打开考点梳理，请回到备考页面查看。');
          return;
        }
        onOpenOutline(item.id);
        return;
      }
      if (item.kind === 'coach_handoff') {
        const result = item.result as CoachHandoffResult | undefined;
        if (!result || result.kind !== 'coach_handoff') {
          setError(item.key, '这个英语 Coach 任务已失效，无法打开。');
          return;
        }
        const detail = await getEnglishCoachSession(result.sessionId).catch(() => undefined);
        if (
          !detail ||
          detail.session.id !== result.sessionId ||
          !Array.isArray(detail.materials) ||
          !detail.materials.some((m) => m.id === result.materialId)
        ) {
          setError(item.key, '该英语 Coach 任务已删除或不可用。');
          return;
        }
        const returnTo = coachReturnTo(result);
        openEnglishCoachHandoff({
          articleId: result.materialId || result.sessionId,
          articleTitle: shortText(result.label, 80) || '英语精读',
          text: shortText(result.label, 80) || '英语精读选段',
          mode: result.mode,
          sessionId: result.sessionId,
          materialId: result.materialId,
          ...(result.taskId ? { taskId: result.taskId } : {}),
          ...(returnTo ? { returnTo } : {})
        });
        return;
      }
      if (item.kind === 'study_task') {
        const result = item.result as StudyTaskResult | undefined;
        if (!result || result.kind !== 'study_task') {
          setError(item.key, '这条学习任务已失效，无法打开。');
          return;
        }
        if (result.action === 'cancelled') {
          setError(item.key, '这条学习任务已取消，无需再打开计划。');
          return;
        }
        const tasks = await listStudyTasks(result.spaceId).catch(() => undefined);
        if (!tasks || !tasks.some((t) => t.id === result.id && (t as { deletedAt?: number }).deletedAt === undefined)) {
          setError(item.key, result.action === 'updated' ? '这条学习任务已再次变动或已删除，无法打开。' : '这条学习任务已删除或不存在，无法打开。');
          return;
        }
        location.hash = `#/spaces/${encodeURIComponent(result.spaceId)}?tab=plan`;
        return;
      }
      if (item.kind === 'web_excerpt') {
        const result = item.result as WebExcerptResult | undefined;
        if (!result || result.kind !== 'web_excerpt') {
          setError(item.key, '这段网页摘录已失效，请重新预览。');
          return;
        }
        try {
          await navigator.clipboard?.writeText(result.text);
        } catch {
          // Clipboard may be unavailable; the text is visible in the card for manual copying.
        }
        copiedKey = item.key;
        return;
      }
      // practice: re-resolve the exam plan and its questions before opening this exact set.
      const result = item.result as PracticeStudyResult | undefined;
      if (!result || result.kind !== 'practice') {
        setError(item.key, '这组题已失效，无法打开。');
        return;
      }
      const plan = await getExamPlan(result.planId).catch(() => undefined);
      if (!plan) {
        setError(item.key, '对应的考试已被删除或不存在，无法打开这组题。');
        return;
      }
      const lists = await Promise.all(plan.spaceIds.map((id) => listQuestions(id).catch(() => [])));
      const available = new Set(lists.flat().map((q) => q.id));
      const remaining = result.questionIds.filter((id) => available.has(id));
      if (result.questionIds.length === 0 || remaining.length === 0) {
        setError(item.key, '这组题已从题库中删除，无法打开。');
        return;
      }
      if (onOpenPractice) {
        onOpenPractice({
          planId: result.planId,
          questionIds: result.questionIds.slice(),
          ...(shortText(result.label, 80) ? { label: shortText(result.label, 80) } : {})
        });
      } else {
        // Outside a lesson workspace there is no local practice surface; open the exam page.
        location.hash = `#/exam/${encodeURIComponent(result.planId)}`;
      }
    } catch {
      setError(item.key, '无法打开这个结果，请稍后重试。');
    } finally {
      busyKey = '';
    }
  }

  async function openEvidenceRef(cardKey: string, ref: EvidenceRef) {
    if (busyKey) return;
    clearError(cardKey);
    busyKey = cardKey;
    try {
      if (ref.kind === 'note') {
        const note = await getNote(ref.id).catch(() => undefined);
        if (!note || (note as { deletedAt?: number }).deletedAt !== undefined) {
          setError(cardKey, '这条笔记已删除或不存在，无法打开。');
          return;
        }
        location.hash = `#/footprints?tab=notes&note=${encodeURIComponent(ref.id)}`;
        return;
      }
      if (ref.kind === 'article') {
        const article = await getArticle(ref.id).catch(() => undefined);
        if (!article) {
          setError(cardKey, '这份资料已删除或不存在，无法打开。');
          return;
        }
        location.hash = `#/read/${encodeURIComponent(ref.id)}${ref.page ? `?page=${ref.page}` : ''}`;
        return;
      }
      if (ref.kind === 'lesson') {
        const lesson = await getLesson(ref.id).catch(() => undefined);
        if (!lesson) {
          setError(cardKey, '这节课已删除或不存在，无法打开。');
          return;
        }
        location.hash = `#/lessons/${encodeURIComponent(ref.id)}`;
        return;
      }
      if (ref.kind === 'inquiry') {
        location.hash = `#/footprints?inquiry=${encodeURIComponent(ref.id)}`;
        return;
      }
      // web_page evidence: sanitized source only; never auto-open an external address.
      if (ref.source) {
        try {
          await navigator.clipboard?.writeText(ref.source);
        } catch {
          // ignore clipboard failure
        }
      }
    } finally {
      busyKey = '';
    }
  }
</script>

{#if cards.out.length > 0 || cards.evidence.length > 0}
  <div class="study-results" aria-label="学习结果">
    {#each cards.out as item (item.key)}
      {@const web = item.kind === 'web_excerpt' ? (item.result as WebExcerptResult | undefined) : undefined}
      {@const task = item.kind === 'study_task' ? (item.result as StudyTaskResult | undefined) : undefined}
      <div class="study-card" class:is-excerpt={item.kind === 'web_excerpt'}>
        <span class="study-kind"><Icon name={KIND_ICON[item.kind]} size={12} />{KIND_LABEL[item.kind]}</span>
        <span class="study-label" title={item.label}>{item.label}</span>
        {#if item.kind === 'practice'}
          <span class="study-note">已存入题库</span>
        {:else if item.kind === 'web_excerpt'}
          <span class="study-note">仅本地预览，尚未写入笔记</span>
        {:else if item.kind === 'coach_handoff'}
          <span class="study-note">可进入指定精读任务</span>
        {:else if item.kind === 'study_task'}
          {#if task?.action === 'cancelled'}
            <span class="study-note">已移入可恢复回收站</span>
          {:else if task?.action === 'updated'}
            <span class="study-note">已调整，打开课程计划查看</span>
          {:else}
            <span class="study-note">打开课程计划查看</span>
          {/if}
        {/if}
        {#if !(item.kind === 'study_task' && task?.action === 'cancelled')}
          <button
            type="button"
            class="btn btn-sm study-open"
            disabled={busyKey === item.key}
            onclick={() => void openCard(item)}
          >
            {busyKey === item.key ? '正在打开…' : item.kind === 'web_excerpt' && copiedKey === item.key ? '已复制' : ACTION_LABEL[item.kind]}
          </button>
        {/if}
        {#if item.kind === 'web_excerpt' && web && onAskExcerpt}
          <button type="button" class="btn btn-sm study-open" onclick={() => onAskExcerpt?.(web)}>让伴学存为笔记</button>
        {/if}
        {#if item.kind === 'web_excerpt' && web}
          <p class="study-excerpt">{web.text}</p>
          <p class="study-excerpt-meta">{web.domain} · {web.source}</p>
        {/if}
        {#if errors[item.key]}
          <span class="study-err" role="alert">{errors[item.key]}</span>
        {/if}
      </div>
    {/each}
    {#each cards.evidence as ev (ev.key)}
      <span class="study-evidence">
        <Icon name="search" size={11} />{ev.label}
        {#each ev.refs as ref (ref.kind + ':' + ref.id)}
          {#if ref.kind === 'web_page'}
            <span class="study-ref is-static" title={ref.source ?? ref.label}>{ref.label}</span>
          {:else}
            <button
              type="button"
              class="study-ref"
              disabled={busyKey === ev.key}
              onclick={() => void openEvidenceRef(ev.key, ref)}
            >{ref.label}</button>
          {/if}
        {/each}
      </span>
      {#if errors[ev.key]}<span class="study-err" role="alert">{errors[ev.key]}</span>{/if}
    {/each}
  </div>
{/if}

<style>
  .study-results {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-top: 8px;
  }

  .study-card {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
    max-width: 100%;
    padding: 5px 7px;
    border-radius: 9px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    font-size: 12px;
    line-height: 1.5;
    color: var(--ink-2);
  }

  .study-card.is-excerpt {
    flex-direction: row;
    align-items: center;
    width: 100%;
  }

  .study-excerpt {
    flex: 1 1 100%;
    margin: 2px 0 0;
    padding: 6px 8px;
    max-height: 160px;
    overflow-y: auto;
    border-left: 3px solid var(--green-700);
    border-radius: 0 6px 6px 0;
    background: var(--paper);
    color: var(--ink);
    font-size: 12.5px;
    line-height: 1.65;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .study-excerpt-meta {
    flex: 1 1 100%;
    margin: 0;
    color: var(--ink-3);
    font-size: 11px;
    overflow-wrap: anywhere;
  }

  .study-kind {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    flex: none;
    padding: 0 6px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 10.5px;
    font-weight: 600;
  }

  .study-label {
    min-width: 0;
    max-width: 100%;
    overflow-wrap: anywhere;
    color: var(--ink);
    font-weight: 500;
  }

  .study-note {
    flex: none;
    font-size: 10.5px;
    color: var(--ink-3);
  }

  .study-open {
    flex: none;
    height: auto;
    padding: 2px 8px;
    font-size: 11.5px;
    white-space: normal;
  }

  .study-err {
    flex-basis: 100%;
    font-size: 11.5px;
    color: var(--danger, #b42318);
  }

  .study-evidence {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    padding: 2px 8px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper);
    color: var(--ink-3);
    font-size: 11px;
    line-height: 1.5;
    max-width: 100%;
    overflow-wrap: anywhere;
  }

  .study-ref {
    border: 1px solid color-mix(in srgb, var(--green-700) 25%, var(--rule));
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
    padding: 0 6px;
    font: inherit;
    font-size: 10.5px;
    font-weight: 600;
    cursor: pointer;
  }

  .study-ref:hover:not(:disabled) { background: var(--card); }
  .study-ref:disabled { opacity: 0.55; cursor: default; }
  .study-ref.is-static { cursor: default; font-weight: 500; }
</style>
