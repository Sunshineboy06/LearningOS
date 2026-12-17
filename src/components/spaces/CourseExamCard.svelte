<script lang="ts">
  import {
    formatLocalDate,
    type ExamPlan,
    type ExamPlanStage,
    type SpaceStats
  } from '../../lib';
  import Icon from '../Icon.svelte';
  import QuickExamForm from '../exam/QuickExamForm.svelte';

  const STAGES: { id: ExamPlanStage; label: string }[] = [
    { id: 'outline', label: '考点梳理' },
    { id: 'diagnose', label: '诊断测试' },
    { id: 'drill', label: '专项训练' },
    { id: 'mock', label: '限时模考' },
    { id: 'final', label: '考前冲刺' }
  ];

  const KIND_LABEL: Record<ExamPlan['kind'], string> = {
    quiz: '小测',
    midterm: '期中',
    final: '期末',
    other: '其他'
  };

  interface Props {
    spaceId: string;
    spaceName: string;
    plans: ExamPlan[];
    selected?: ExamPlan;
    choose: (id: string) => void;
    stats?: SpaceStats | null;
  }

  let { spaceId, spaceName, plans, selected, choose, stats }: Props = $props();

  let adding = $state(false);
  const todayStr = formatLocalDate(new Date());

  function daysUntil(date: string): number {
    return Math.round((Date.parse(date) - Date.parse(todayStr)) / 86_400_000);
  }

  let sortedPlans = $derived(
    [...plans].sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')))
  );
  let daysLeft = $derived(selected ? daysUntil(selected.date) : 0);
  let stageIndex = $derived(
    selected ? Math.max(0, STAGES.findIndex((s) => s.id === selected!.stage)) : 0
  );
  let stageLabel = $derived(STAGES[stageIndex]?.label ?? STAGES[0].label);
  let scopeText = $derived(selected?.scopeText.trim() || '整门课');
  let gapText = $derived(
    stats && stats.openWrongQuestionsCount > 0 ? `还有 ${stats.openWrongQuestionsCount} 道错题没掌握` : ''
  );

  function toggleAdding() {
    adding = !adding;
  }

  function handleCreated(plan: ExamPlan, goToExam: boolean) {
    adding = false;
    choose(plan.id);
    if (goToExam && typeof window !== 'undefined') {
      window.location.hash = `#/exam/${encodeURIComponent(plan.id)}`;
    }
  }
</script>

{#if plans.length === 0}
  {#if adding}
    <section class="exam-card is-form" aria-label="添加考试">
      <QuickExamForm
        {spaceId}
        {spaceName}
        onCreated={handleCreated}
        onCancel={() => (adding = false)}
      />
    </section>
  {:else}
    <section class="exam-empty" aria-label="课程考试">
      <div class="exam-empty-copy">
        <strong>这门课还没有考试</strong>
        <span>老师说了考试时间就加上，平时照常学。</span>
      </div>
      <button type="button" class="btn btn-sm" onclick={toggleAdding}>
        <Icon name="plus" size={14} />
        添加考试
      </button>
    </section>
  {/if}
{:else if selected}
  <section class="exam-card tile-card" aria-label="课程考试">
    <div class="exam-top">
      <span class="exam-kicker">最近考试</span>
      {#if plans.length > 1}
        <label class="exam-picker">
          <span class="sr-only">切换考试</span>
          <select
            aria-label="切换考试"
            value={selected.id}
            onchange={(e) => choose(e.currentTarget.value)}
          >
            {#each sortedPlans as p (p.id)}
              <option value={p.id}>
                {p.title} · {p.date}{p.date < todayStr ? '（已结束）' : ''}
              </option>
            {/each}
          </select>
        </label>
      {/if}
    </div>

    <div class="exam-main">
      <div
        class="exam-count"
        class:is-today={daysLeft === 0}
        class:is-ended={daysLeft < 0}
        class:is-near={daysLeft > 0 && daysLeft <= 14}
      >
        {#if daysLeft > 0}
          <strong class="exam-days">{daysLeft}</strong>
          <span class="exam-days-unit">天后</span>
        {:else if daysLeft === 0}
          <strong class="exam-days is-text">今天</strong>
        {:else}
          <strong class="exam-days is-text">已结束</strong>
        {/if}
      </div>

      <div class="exam-info">
        <h3 class="exam-title">{selected.title}</h3>
        <div class="exam-meta">
          <span class="exam-date">
            <Icon name="calendar" size={12} />
            {selected.date}{selected.time ? ` ${selected.time}` : ''}
          </span>
          <span class="exam-kind">{KIND_LABEL[selected.kind]}</span>
          <span class="exam-scope" title={scopeText}>范围：{scopeText}</span>
        </div>
        <p class="exam-stage">现在在：{stageLabel}</p>
        {#if gapText}<p class="exam-gap">{gapText}</p>{/if}
        <div
          class="exam-progress"
          role="progressbar"
          aria-label={`备考进度：第 ${stageIndex + 1} 阶段，共 ${STAGES.length} 阶段`}
          aria-valuemin="1"
          aria-valuemax={STAGES.length}
          aria-valuenow={stageIndex + 1}
        >
          {#each STAGES as s, i (s.id)}
            <span class="exam-seg" class:is-done={i < stageIndex} class:is-current={i === stageIndex}></span>
          {/each}
        </div>
      </div>

      <a class="btn btn-primary exam-go" href={`#/exam/${encodeURIComponent(selected.id)}`}><Icon name="exam" size={16} />继续备考</a>
    </div>
  </section>
{/if}

<style>
  .exam-card {
    border-radius: 14px;
    min-width: 0;
  }

  .exam-card.tile-card {
    padding: 16px 18px;
  }

  .exam-card.is-form {
    padding: 0;
  }

  .exam-empty {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 16px 18px;
    border-radius: 14px;
    border: 1px dashed var(--rule-strong, var(--rule));
    background: color-mix(in srgb, var(--card) 55%, transparent);
  }

  .exam-empty-copy {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .exam-empty-copy strong {
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
  }

  .exam-empty-copy span {
    font-size: 12.5px;
    color: var(--ink-2);
    line-height: 1.5;
  }

  .exam-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 10px;
  }

  .exam-kicker {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .exam-picker select {
    max-width: 100%;
    padding: 4px 8px;
    border-radius: 8px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font: inherit;
    font-size: 12px;
  }

  .exam-main {
    display: flex;
    align-items: center;
    gap: 18px;
    min-width: 0;
  }

  .exam-count {
    flex: 0 0 auto;
    min-width: 76px;
    display: flex;
    align-items: baseline;
    gap: 3px;
    color: var(--ink);
  }

  .exam-days {
    font-family: var(--font-display);
    font-size: 40px;
    font-weight: 700;
    line-height: 1;
    font-variant-numeric: tabular-nums;
    letter-spacing: -0.03em;
  }

  .exam-days.is-text {
    font-size: 24px;
    letter-spacing: -0.01em;
  }

  .exam-days-unit {
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .exam-count.is-near {
    color: var(--phase-sunset-accent, #d9705a);
  }

  .exam-count.is-ended {
    color: var(--ink-3);
  }

  .exam-count.is-ended .exam-days {
    color: var(--ink-3);
  }

  .exam-info {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .exam-title {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    line-height: 1.35;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .exam-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: 12px;
    color: var(--ink-2);
  }

  .exam-date {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex: 0 0 auto;
    font-variant-numeric: tabular-nums;
  }

  .exam-kind {
    flex: 0 0 auto;
    padding: 1px 7px;
    border-radius: 99px;
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 11px;
    font-weight: 600;
  }

  .exam-scope {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--ink-3);
  }

  .exam-stage {
    margin: 0;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .exam-gap {
    margin: 0;
    font-size: 12px;
    color: var(--brass-ink);
  }

  .exam-progress {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 4px;
    margin-top: 5px;
    max-width: 420px;
  }

  .exam-seg {
    height: 5px;
    border-radius: 999px;
    background: var(--rule);
  }

  .exam-seg.is-done {
    background: var(--green-700);
  }

  .exam-seg.is-current {
    background: var(--primary-mid, var(--green-700));
  }

  .exam-go {
    flex: 0 0 auto;
    text-decoration: none;
  }

  @media (max-width: 760px) {
    .exam-main {
      flex-wrap: wrap;
      gap: 10px 14px;
    }

    .exam-count {
      min-width: 64px;
    }

    .exam-days {
      font-size: 34px;
    }

    .exam-days.is-text {
      font-size: 21px;
    }

    .exam-info {
      flex: 1 1 180px;
    }

    .exam-go {
      flex: 1 1 100%;
      justify-content: center;
    }

    .exam-empty {
      align-items: flex-start;
      flex-direction: column;
    }
  }
</style>
