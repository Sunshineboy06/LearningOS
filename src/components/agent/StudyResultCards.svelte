<script lang="ts">
  import {
    getExamPlan,
    getFlashcard,
    getNote,
    listExamSheets,
    listQuestions
  } from '../../lib';
  import Icon from '../Icon.svelte';
  import type { PracticeStudyResult, StudyResult } from './contract';
  import { isDisplayableResult, resultText, shortText } from './toolEvents';

  interface Props {
    results?: StudyResult[];
    /** Older assistant messages only stored a sheet id; render it once, never beside a matching result. */
    examSheetId?: string;
    spaceId?: string;
    examPlanId?: string;
    onOpenOutline?: (id: string) => void;
    onOpenPractice?: (target: { planId: string; questionIds: string[]; label?: string }) => void;
  }

  let {
    results = [],
    examSheetId,
    spaceId,
    examPlanId,
    onOpenOutline,
    onOpenPractice
  }: Props = $props();

  type CardKind = 'note' | 'card' | 'outline' | 'practice';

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
  }

  const KIND_LABEL: Record<CardKind, string> = {
    note: '笔记',
    card: '闪卡',
    outline: '考点梳理',
    practice: '题组'
  };

  const ACTION_LABEL: Record<CardKind, string> = {
    note: '打开笔记',
    card: '打开闪卡',
    outline: '查看这版考点梳理',
    practice: '开始练习'
  };

  const KIND_ICON: Record<CardKind, 'note' | 'bookmark' | 'brain' | 'review'> = {
    note: 'note',
    card: 'bookmark',
    outline: 'brain',
    practice: 'review'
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
        evidence.push({ key, label });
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
</script>

{#if cards.out.length > 0 || cards.evidence.length > 0}
  <div class="study-results" aria-label="学习结果">
    {#each cards.out as item (item.key)}
      <div class="study-card">
        <span class="study-kind"><Icon name={KIND_ICON[item.kind]} size={12} />{KIND_LABEL[item.kind]}</span>
        <span class="study-label" title={item.label}>{item.label}</span>
        {#if item.kind === 'practice'}
          <span class="study-note">已存入题库</span>
        {/if}
        <button
          type="button"
          class="btn btn-sm study-open"
          disabled={busyKey === item.key}
          onclick={() => void openCard(item)}
        >
          {busyKey === item.key ? '正在打开…' : ACTION_LABEL[item.kind]}
        </button>
        {#if errors[item.key]}
          <span class="study-err" role="alert">{errors[item.key]}</span>
        {/if}
      </div>
    {/each}
    {#each cards.evidence as ev (ev.key)}
      <span class="study-evidence"><Icon name="search" size={11} />{ev.label}</span>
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
</style>
