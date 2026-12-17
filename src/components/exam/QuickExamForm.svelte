<script lang="ts">
  import Icon from '../Icon.svelte';
  import { untrack } from 'svelte';
  import { createExamPlan, type ExamPlan, type StudySpace } from '../../lib';

  const KIND_OPTIONS: { id: ExamPlan['kind']; label: string }[] = [
    { id: 'quiz', label: '小测' },
    { id: 'midterm', label: '期中' },
    { id: 'final', label: '期末' },
    { id: 'other', label: '其他' }
  ];

  interface Props {
    /** Single-course context (course overview): the course is already chosen. */
    spaceId?: string;
    spaceName?: string;
    /** When given, shows a multi-select of courses (the exam list page). */
    courses?: StudySpace[];
    initialSpaceIds?: string[];
    onCreated: (plan: ExamPlan, goToExam: boolean) => void;
    onCancel?: () => void;
  }

  let { spaceId, spaceName, courses, initialSpaceIds, onCreated, onCancel }: Props = $props();

  function baseNameFor(
    selectedIds: string[],
    singleId: string | undefined,
    singleName: string | undefined,
    list: StudySpace[] | undefined
  ): string {
    if (singleId) return (singleName ?? '').trim();
    const names = (list ?? []).filter((c) => selectedIds.includes(c.id)).map((c) => c.name).filter(Boolean);
    if (names.length === 0) return '';
    if (names.length === 1) return names[0];
    return `${names[0]}等 ${names.length} 门`;
  }

  const initialPicked = untrack(() =>
    initialSpaceIds
      ? [...initialSpaceIds]
      : spaceId
        ? [spaceId]
        : courses && courses.length === 1
          ? [courses[0].id]
          : []
  );
  const initialKind: ExamPlan['kind'] = 'final';
  const initialBase = untrack(() => baseNameFor(initialPicked, spaceId, spaceName, courses));
  const initialTitle = `${initialBase ? `${initialBase} ` : ''}${KIND_OPTIONS.find((o) => o.id === initialKind)!.label}`;

  let kind = $state<ExamPlan['kind']>(initialKind);
  let date = $state('');
  let title = $state(initialTitle);
  let nameTouched = $state(false);
  let pickedSpaces = $state<string[]>(initialPicked);
  let busy = $state(false);
  let error = $state('');
  let dateError = $state('');
  let dateEl = $state<HTMLInputElement | null>(null);

  let kindLabel = $derived(KIND_OPTIONS.find((o) => o.id === kind)?.label ?? '');
  let courseBaseName = $derived(baseNameFor(pickedSpaces, spaceId, spaceName, courses));
  let autoTitle = $derived(courseBaseName ? `${courseBaseName} ${kindLabel}` : kindLabel);

  // Name follows the course and type until the user edits it.
  $effect(() => {
    if (!nameTouched) title = autoTitle;
  });

  function toggleCourse(id: string) {
    pickedSpaces = pickedSpaces.includes(id) ? pickedSpaces.filter((x) => x !== id) : [...pickedSpaces, id];
  }

  async function create(goToExam: boolean) {
    if (busy) return;
    error = '';
    if (!date) {
      dateError = '先选考试日期';
      dateEl?.focus();
      return;
    }
    dateError = '';
    busy = true;
    try {
      const plan = await createExamPlan({
        title: title.trim() || autoTitle,
        date,
        kind,
        spaceIds: [...pickedSpaces],
        scopeText: ''
      });
      onCreated(plan, goToExam);
    } catch (err) {
      error = err instanceof Error ? err.message : '创建失败，请稍后重试。';
    } finally {
      busy = false;
    }
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    void create(true);
  }
</script>

<form class="quick-exam" onsubmit={handleSubmit} novalidate>
  <div class="qe-grid">
    <label class="qe-field">
      <span>考试名称</span>
      <input
        class="field-input"
        bind:value={title}
        oninput={() => (nameTouched = true)}
        placeholder={autoTitle}
      />
    </label>
    <label class="qe-field">
      <span>日期</span>
      <input
        class="field-input"
        type="date"
        bind:this={dateEl}
        bind:value={date}
        oninput={() => (dateError = '')}
        aria-invalid={dateError ? 'true' : undefined}
      />
      {#if dateError}<em class="qe-error" role="alert">{dateError}</em>{/if}
    </label>
  </div>

  <div class="qe-field">
    <span id="quick-exam-kind-label">类型</span>
    <div class="qe-seg" role="group" aria-labelledby="quick-exam-kind-label">
      {#each KIND_OPTIONS as opt (opt.id)}
        <button
          type="button"
          class="qe-seg-btn"
          class:is-active={kind === opt.id}
          aria-pressed={kind === opt.id}
          onclick={() => (kind = opt.id)}
        >
          {opt.label}
        </button>
      {/each}
    </div>
  </div>

  {#if courses}
    <fieldset class="qe-courses">
      <legend>课程（可多选）</legend>
      <div class="qe-chips">
        {#each courses as c (c.id)}
          <button
            type="button"
            class="qe-chip"
            class:is-on={pickedSpaces.includes(c.id)}
            aria-pressed={pickedSpaces.includes(c.id)}
            onclick={() => toggleCourse(c.id)}
          >
            {c.name}
          </button>
        {/each}
      </div>
      {#if courses.length === 0}
        <p class="qe-hint">还没有课程。可以先建考试，之后再关联；或者先去「课程」建一门。</p>
      {/if}
    </fieldset>
  {/if}

  {#if error}<p class="qe-error" role="alert">{error}</p>{/if}

  <div class="qe-actions">
    <button type="submit" class="btn btn-primary" disabled={busy}><Icon name="exam" size={16} />
      {busy ? '创建中…' : '创建并去备考'}
    </button>
    <button type="button" class="btn" disabled={busy} onclick={() => void create(false)}><Icon name="plus" size={16} />只创建</button>
    {#if onCancel}
      <button type="button" class="btn btn-ghost" disabled={busy} onclick={onCancel}>取消</button>
    {/if}
  </div>
  <p class="qe-note">范围、目标和要考的课堂，可以以后在备考里补。不填就默认整门课。</p>
</form>

<style>
  .quick-exam {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 18px 20px;
    border-radius: 14px;
    background: var(--glass-fill);
    border: 1px solid var(--glass-edge);
    min-width: 0;
  }

  .qe-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
    gap: 12px 16px;
  }

  .qe-field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
    min-width: 0;
  }

  .qe-field .field-input {
    width: 100%;
    min-width: 0;
  }

  .qe-seg {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 3px;
    border-radius: 9999px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    align-self: flex-start;
    max-width: 100%;
  }

  .qe-seg-btn {
    padding: 6px 15px;
    border: 0;
    border-radius: 9999px;
    background: transparent;
    color: var(--ink-2);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .qe-seg-btn:hover:not(.is-active) {
    background: var(--surface-hover);
    color: var(--ink);
  }

  .qe-seg-btn.is-active {
    background: var(--ink);
    color: var(--paper-2);
  }

  .qe-seg-btn:focus-visible,
  .qe-chip:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: 1px;
  }

  .qe-courses {
    display: flex;
    flex-direction: column;
    gap: 7px;
    border: 0;
    padding: 0;
    margin: 0;
    min-width: 0;
  }

  .qe-courses legend {
    padding: 0;
    margin-bottom: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .qe-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .qe-chip {
    padding: 6px 12px;
    border-radius: 999px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
  }

  .qe-chip:hover {
    border-color: var(--rule-strong, var(--rule));
    color: var(--ink);
  }

  .qe-chip.is-on {
    background: var(--primary-wash);
    border-color: color-mix(in srgb, var(--green-700) 40%, transparent);
    color: var(--green-700);
  }

  .qe-hint {
    margin: 0;
    font-size: 12px;
    color: var(--ink-3);
  }

  .qe-error {
    margin: 0;
    font-style: normal;
    font-size: 12px;
    font-weight: 500;
    color: var(--danger);
  }

  .qe-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }

  .qe-note {
    margin: 0;
    font-size: 12px;
    line-height: 1.55;
    color: var(--ink-3);
  }

  @media (max-width: 600px) {
    .quick-exam {
      padding: 14px;
    }

    .qe-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .qe-actions .btn {
      flex: 1 1 auto;
    }
  }
</style>
