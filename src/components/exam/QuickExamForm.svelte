<script lang="ts">
  import Icon from '../Icon.svelte';
  import { onMount, untrack } from 'svelte';
  import { createExamPlan, type ExamPlan, type StudySpace } from '../../lib';
  import { currentSourceHash } from '../navigation';
  import {
    courseBaseName,
    dateWithOffset,
    EXAM_KIND_OPTIONS,
    isValidLocalDate,
    pickInitialSpaceIds,
    suggestExamTitle,
    type QuickExamPatch
  } from './examForm';

  interface Props {
    /** Single-course context (course overview): the course is already chosen. */
    spaceId?: string;
    spaceName?: string;
    /** When given, shows a multi-select of courses (the exam list page). */
    courses?: StudySpace[];
    initialSpaceIds?: string[];
    /** The course the user is coming from, used as the default selection. */
    currentSpaceId?: string;
    /** When given, edits this plan instead of creating a new one. */
    plan?: ExamPlan;
    updatePlan?: (id: string, patch: QuickExamPatch) => Promise<ExamPlan | undefined>;
    onCreated?: (plan: ExamPlan, goToExam: boolean) => void;
    onUpdated?: (plan: ExamPlan) => void;
    onCancel?: () => void;
  }

  let {
    spaceId,
    spaceName,
    courses,
    initialSpaceIds,
    currentSpaceId,
    plan,
    updatePlan,
    onCreated,
    onUpdated,
    onCancel
  }: Props = $props();

  const editingPlan = untrack(() => plan ?? null);
  const initialKind: ExamPlan['kind'] = untrack(() => plan?.kind ?? 'final');
  const initialPicked = untrack(() =>
    plan
      ? [...plan.spaceIds]
      : pickInitialSpaceIds({
          explicit: initialSpaceIds,
          singleSpaceId: spaceId,
          currentSpaceId,
          sourceHash: currentSourceHash(),
          courses
        })
  );
  const initialTitle = untrack(() => {
    if (plan) return plan.title;
    return suggestExamTitle(
      courseBaseName(initialPicked, spaceId, spaceName, courses),
      initialKind
    );
  });
  const today = dateWithOffset(0);
  const quickDates = [
    { key: 'today', label: '今天', value: today },
    { key: 'tomorrow', label: '明天', value: dateWithOffset(1) },
    { key: 'week', label: '一周后', value: dateWithOffset(7) }
  ];
  const courseRequired = untrack(
    () => !editingPlan && Boolean(courses !== undefined || spaceId || currentSpaceId)
  );

  let title = $state(initialTitle);
  let date = $state(untrack(() => plan?.date ?? ''));
  let kind = $state<ExamPlan['kind']>(initialKind);
  let pickedSpaces = $state<string[]>([...initialPicked]);
  let nameTouched = $state(Boolean(editingPlan));
  let busy = $state(false);
  let titleError = $state('');
  let dateError = $state('');
  let courseError = $state('');
  let formError = $state('');
  let titleEl = $state<HTMLInputElement | null>(null);
  let dateEl = $state<HTMLInputElement | null>(null);
  let courseGroupEl = $state<HTMLElement | null>(null);

  let autoTitle = $derived(
    suggestExamTitle(courseBaseName(pickedSpaces, spaceId, spaceName, courses), kind)
  );

  // Name follows the course and type until the user edits it.
  $effect(() => {
    if (nameTouched) return;
    if (title !== autoTitle) title = autoTitle;
    if (autoTitle.trim() && titleError) titleError = '';
  });

  onMount(() => {
    titleEl?.focus();
  });

  function toggleCourse(id: string) {
    pickedSpaces = pickedSpaces.includes(id)
      ? pickedSpaces.filter((x) => x !== id)
      : [...pickedSpaces, id];
    courseError = '';
    formError = '';
  }

  function pickDate(value: string) {
    date = value;
    dateError = '';
    formError = '';
  }

  function validate(): boolean {
    const nextTitleError = title.trim() ? '' : '先填写考试名称';
    const nextDateError = !date
      ? '先选考试日期'
      : !isValidLocalDate(date)
        ? '日期格式应为 YYYY-MM-DD'
        : '';
    const nextCourseError =
      courseRequired && pickedSpaces.length === 0
        ? courses && courses.length === 0
          ? '还没有课程，先去「课程」建一门再添加考试'
          : '先选择至少一门关联课程'
        : '';
    titleError = nextTitleError;
    dateError = nextDateError;
    courseError = nextCourseError;
    formError = '';
    if (nextTitleError) {
      titleEl?.focus();
      return false;
    }
    if (nextDateError) {
      dateEl?.focus();
      return false;
    }
    if (nextCourseError) {
      courseGroupEl?.querySelector<HTMLButtonElement>('button')?.focus();
      return false;
    }
    return true;
  }

  async function submit(goToExam: boolean) {
    if (busy) return;
    if (!validate()) return;
    const patch: QuickExamPatch = {
      title: title.trim(),
      date,
      kind,
      spaceIds: [...pickedSpaces]
    };
    busy = true;
    try {
      if (editingPlan) {
        if (!updatePlan) throw new Error('当前无法保存修改，请刷新后重试。');
        const updated = await updatePlan(editingPlan.id, patch);
        if (!updated) throw new Error('保存失败，这场考试可能已被删除。');
        onUpdated?.(updated);
      } else {
        const created = await createExamPlan(patch);
        onCreated?.(created, goToExam);
      }
    } catch (err) {
      formError =
        err instanceof Error
          ? err.message
          : editingPlan
            ? '保存失败，请稍后重试。'
            : '创建失败，请稍后重试。';
    } finally {
      busy = false;
    }
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    void submit(true);
  }
</script>

<form class="quick-exam" onsubmit={handleSubmit} novalidate data-tour="exam-form">
  <div class="qe-grid">
    <label class="qe-field">
      <span>考试名称</span>
      <input
        class="field-input"
        bind:this={titleEl}
        bind:value={title}
        oninput={() => {
          nameTouched = true;
          titleError = '';
          formError = '';
        }}
        placeholder="比如：高等数学 · 期末考试"
        required
        aria-required="true"
        aria-invalid={titleError ? 'true' : undefined}
        aria-describedby={titleError ? 'quick-exam-title-error' : undefined}
        autocomplete="off"
      />
      {#if titleError}
        <em class="qe-error" id="quick-exam-title-error" role="alert">{titleError}</em>
      {/if}
    </label>

    <div class="qe-field qe-date-field">
      <span id="quick-exam-date-label">考试日期</span>
      <div class="qe-quick-dates" role="group" aria-labelledby="quick-exam-date-label">
        {#each quickDates as q (q.key)}
          <button
            type="button"
            class="qe-date-chip"
            aria-pressed={date === q.value}
            data-quick-date={q.key}
            onclick={() => pickDate(q.value)}
          >
            {q.label}<small>{q.value.slice(5).replace('-', '/')}</small>
          </button>
        {/each}
      </div>
      <label class="qe-custom-date">
        <span class="qe-custom-date-label">自选</span>
        <input
          class="field-input"
          type="date"
          bind:this={dateEl}
          bind:value={date}
          oninput={() => {
            dateError = '';
            formError = '';
          }}
          aria-label="自选考试日期"
          required
          aria-required="true"
          aria-invalid={dateError ? 'true' : undefined}
          aria-describedby={dateError ? 'quick-exam-date-error' : undefined}
        />
      </label>
      {#if dateError}
        <em class="qe-error" id="quick-exam-date-error" role="alert">{dateError}</em>
      {/if}
    </div>
  </div>

  <div class="qe-field">
    <span id="quick-exam-kind-label">类型（可选）</span>
    <div class="qe-seg" role="group" aria-labelledby="quick-exam-kind-label">
      {#each EXAM_KIND_OPTIONS as opt (opt.id)}
        <button
          type="button"
          class="qe-seg-btn"
          class:is-active={kind === opt.id}
          aria-pressed={kind === opt.id}
          onclick={() => {
            kind = opt.id;
            formError = '';
          }}
        >
          {opt.label}
        </button>
      {/each}
    </div>
  </div>

  {#if courses !== undefined}
    <!-- svelte-ignore a11y_role_supports_aria_props_implicit -->
    <fieldset
      class="qe-courses"
      data-tour="exam-form-scope"
      aria-required={courseRequired ? 'true' : undefined}
      aria-describedby={courseError ? 'quick-exam-course-error' : undefined}
    >
      <legend>关联课程（可多选）</legend>
      {#if courses.length === 0}
        <p class="qe-hint">还没有课程。先去「课程」建一门，再回来添加考试。</p>
      {:else}
        <div class="qe-chips" bind:this={courseGroupEl}>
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
      {/if}
      {#if courseError}
        <em class="qe-error" id="quick-exam-course-error" role="alert">{courseError}</em>
      {/if}
    </fieldset>
  {:else if spaceId}
    <div class="qe-courses-fixed" role="group" aria-label="关联课程">
      <span class="qe-courses-fixed-label">关联课程</span>
      <span class="qe-chip is-on">{spaceName?.trim() || '当前课程'}（当前课程）</span>
    </div>
  {/if}

  {#if formError}
    <p class="qe-error qe-form-error" role="alert">{formError}</p>
  {/if}

  <div class="qe-actions">
    <button type="submit" class="btn btn-primary" disabled={busy}>
      <Icon name={editingPlan ? 'check' : 'exam'} size={16} />
      {busy
        ? editingPlan
          ? '保存中…'
          : '创建中…'
        : editingPlan
          ? '保存修改'
          : '创建考试'}
    </button>
    {#if !editingPlan}
      <button type="button" class="btn" disabled={busy} onclick={() => void submit(false)}>
        <Icon name="plus" size={16} />只创建
      </button>
    {/if}
    {#if onCancel}
      <button type="button" class="btn btn-ghost" disabled={busy} onclick={onCancel}>取消</button>
    {/if}
  </div>
  {#if editingPlan}
    <p class="qe-note">只修改名称、日期、类型和课程；范围、目标和课堂设置保持不变。</p>
  {:else}
    <p class="qe-note">创建后会直接进入这场考试的计划。范围、目标和要考的课堂，可以以后在备考里补。不填就默认整门课。</p>
  {/if}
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
    grid-template-columns: minmax(0, 1.25fr) minmax(260px, 0.9fr);
    gap: 12px 16px;
    align-items: start;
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

  .qe-date-field {
    gap: 7px;
  }

  .qe-quick-dates {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .qe-date-chip {
    display: inline-flex;
    align-items: baseline;
    gap: 4px;
    padding: 5px 10px;
    border-radius: 999px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color var(--duration-fast, 0.15s) ease,
      border-color var(--duration-fast, 0.15s) ease,
      color var(--duration-fast, 0.15s) ease;
  }

  .qe-date-chip small {
    font-size: 10.5px;
    font-weight: 500;
    opacity: 0.78;
    font-variant-numeric: tabular-nums;
  }

  .qe-date-chip:hover {
    border-color: var(--rule-strong, var(--rule));
    color: var(--ink);
  }

  .qe-date-chip[aria-pressed='true'] {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--paper-2);
  }

  .qe-custom-date {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-weight: 500;
  }

  .qe-custom-date-label {
    flex: none;
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .qe-custom-date .field-input {
    flex: 1;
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

  .qe-date-chip:focus-visible,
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

  .qe-courses-fixed {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .qe-courses-fixed-label {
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
    display: inline-flex;
    align-items: center;
    padding: 6px 12px;
    border-radius: 999px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    max-width: 100%;
    overflow-wrap: anywhere;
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

  .qe-form-error {
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--danger-wash);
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

  @media (max-width: 720px) {
    .qe-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 600px) {
    .quick-exam {
      padding: 14px;
    }

    .qe-actions .btn {
      flex: 1 1 auto;
    }
  }
</style>
