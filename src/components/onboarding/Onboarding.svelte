<script lang="ts">
  import Icon from '../Icon.svelte';
  // C1 + C2: the first-run guide. Step one asks what the user needs most and gets them to a
  // usable state in one move; step two offers to set up AI (skippable). Both steps can be skipped.
  import { onMount, tick } from 'svelte';
  import {
    aiConfigured,
    createExamPlan,
    createSpace,
    listArticles,
    onProvidersChanged,
    type ExamPlan
  } from '../../lib';
  import AiSetup from '../settings/AiSetup.svelte';
  import { finishOnboarding, type OnboardingPath } from './onboarding';

  interface Props {
    onNavigate: (hash: string) => void;
    onDone: () => void;
  }

  let { onNavigate, onDone }: Props = $props();

  type Step = 'choose' | 'course' | 'exam' | 'ai';

  const KIND_OPTIONS: { id: ExamPlan['kind']; label: string }[] = [
    { id: 'quiz', label: '小测' },
    { id: 'midterm', label: '期中' },
    { id: 'final', label: '期末' },
    { id: 'other', label: '其他' }
  ];

  let step = $state<Step>('choose');
  let path = $state<OnboardingPath | undefined>(undefined);
  /** Where to land when the guide closes. */
  let target = $state<string | null>(null);

  let courseName = $state('');
  let examKind = $state<ExamPlan['kind']>('final');
  let examDate = $state('');
  let busy = $state(false);
  let error = $state('');
  let aiReady = $state(aiConfigured());

  let dialogEl = $state<HTMLElement | null>(null);

  let overlayEl = $state<HTMLElement | null>(null);

  onMount(() => {
    void focusStep();
    // Keep keyboard and screen-reader focus inside the guide: the rest of the shell goes inert.
    const parent = overlayEl?.parentElement;
    const blocked = parent
      ? [...parent.children].filter((el) => el !== overlayEl && !el.hasAttribute('inert'))
      : [];
    for (const el of blocked) el.setAttribute('inert', '');
    const unsub = onProvidersChanged(() => {
      aiReady = aiConfigured();
    });
    return () => {
      unsub();
      for (const el of blocked) el.removeAttribute('inert');
    };
  });

  async function focusStep() {
    await tick();
    dialogEl?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }

  function go(next: Step) {
    error = '';
    step = next;
    void focusStep();
  }

  /** After step one: ask about AI only when it is not set up yet. */
  function toAiStep() {
    // Record the choice now: closing the window on the AI step must not lose it (C3 greeting).
    if (path) finishOnboarding(path);
    if (aiConfigured()) finish();
    else go('ai');
  }

  async function chooseRead() {
    path = 'read';
    try {
      const sample = (await listArticles()).find((a) => a.kind === 'sample');
      target = sample ? `/read/${encodeURIComponent(sample.id)}` : '/reading';
    } catch {
      target = '/reading';
    }
    toAiStep();
  }

  async function createCourse(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const name = courseName.trim();
    if (!name) {
      error = '先写个课程名';
      return;
    }
    busy = true;
    error = '';
    try {
      const space = await createSpace({ name });
      path = 'course';
      target = `/spaces/${encodeURIComponent(space.id)}?tab=materials`;
      toAiStep();
    } catch (err) {
      error = err instanceof Error ? err.message : '创建失败，请稍后再试。';
    } finally {
      busy = false;
    }
  }

  async function createExam(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    const name = courseName.trim();
    if (!name) {
      error = '先写个课程名';
      return;
    }
    if (!examDate) {
      error = '先选考试日期';
      return;
    }
    busy = true;
    error = '';
    try {
      const space = await createSpace({ name });
      const kindLabel = KIND_OPTIONS.find((o) => o.id === examKind)?.label ?? '';
      const plan = await createExamPlan({
        title: `${name} ${kindLabel}`,
        date: examDate,
        kind: examKind,
        spaceIds: [space.id],
        scopeText: ''
      });
      path = 'exam';
      target = `/exam/${encodeURIComponent(plan.id)}`;
      toAiStep();
    } catch (err) {
      error = err instanceof Error ? err.message : '创建失败，请稍后再试。';
    } finally {
      busy = false;
    }
  }

  function finish() {
    finishOnboarding(path);
    onDone();
    if (target) onNavigate(target);
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || busy) return;
    event.preventDefault();
    // Esc always means "not now": skip the choice, back out of a form, or leave the AI step.
    if (step === 'choose') go('ai');
    else if (step === 'ai') finish();
    else go('choose');
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="onboarding" role="presentation" bind:this={overlayEl}>
  <div
    class="card"
    role="dialog"
    aria-modal="true"
    aria-labelledby="onboarding-title"
    bind:this={dialogEl}
  >
    {#if step === 'choose'}
      <header class="head">
        <span class="brand">Learning OS</span>
        <button type="button" class="skip" onclick={() => go('ai')}>跳过</button>
      </header>
      <h2 id="onboarding-title">你现在最需要什么？</h2>
      <div class="paths">
        <button type="button" class="path" data-autofocus onclick={() => void chooseRead()}>
          <strong>读英文材料 <span aria-hidden="true">→</span></strong>
          <small>打开一篇示例文章，点一个词试试。</small>
        </button>
        <button type="button" class="path" onclick={() => go('course')}>
          <strong>跟一门课 <span aria-hidden="true">→</span></strong>
          <small>填个课程名，把第一份资料拖进来。</small>
        </button>
        <button type="button" class="path" onclick={() => go('exam')}>
          <strong>快考试了 <span aria-hidden="true">→</span></strong>
          <small>选好考试日期，从梳理考点开始。</small>
        </button>
      </div>
      <p class="note">只问这一次。选哪条都不影响其他功能，侧栏里随时都能去。</p>
    {:else if step === 'course'}
      <header class="head">
        <button type="button" class="back" onclick={() => go('choose')}>‹ 返回</button>
      </header>
      <h2 id="onboarding-title">跟一门课</h2>
      <form class="form" onsubmit={createCourse} novalidate>
        <label class="field">
          <span>课程名</span>
          <input class="field-input" data-autofocus placeholder="比如：概率论" maxlength="40" bind:value={courseName} />
        </label>
        {#if error}<p class="error" role="alert">{error}</p>{/if}
        <button type="submit" class="btn btn-primary wide" disabled={busy}><Icon name="plus" size={16} />
          {busy ? '正在创建…' : '创建课程并添加资料'}
        </button>
      </form>
      <p class="note">考试日期和学习目标都可以以后再补。</p>
    {:else if step === 'exam'}
      <header class="head">
        <button type="button" class="back" onclick={() => go('choose')}>‹ 返回</button>
      </header>
      <h2 id="onboarding-title">快考试了</h2>
      <form class="form" onsubmit={createExam} novalidate>
        <label class="field">
          <span>课程名</span>
          <input class="field-input" data-autofocus placeholder="比如：概率论" maxlength="40" bind:value={courseName} />
        </label>
        <div class="field">
          <span id="onboarding-kind">类型</span>
          <div class="seg" role="group" aria-labelledby="onboarding-kind">
            {#each KIND_OPTIONS as opt (opt.id)}
              <button
                type="button"
                class="seg-btn"
                class:is-active={examKind === opt.id}
                aria-pressed={examKind === opt.id}
                onclick={() => (examKind = opt.id)}
              >
                {opt.label}
              </button>
            {/each}
          </div>
        </div>
        <label class="field">
          <span>考试日期</span>
          <input class="field-input" type="date" bind:value={examDate} />
        </label>
        {#if error}<p class="error" role="alert">{error}</p>{/if}
        <button type="submit" class="btn btn-primary wide" disabled={busy}><Icon name="exam" size={16} />
          {busy ? '正在创建…' : '创建并去备考'}
        </button>
      </form>
      <p class="note">创建后会进入备考页，可以导入课程资料、填写考试范围，或直接开始诊断测试。不填范围默认整门课。</p>
    {:else}
      <header class="head">
        <span class="brand">最后一步</span>
      </header>
      <h2 id="onboarding-title">配好 AI，就能边读边问、批改作文、出题诊断</h2>
      <div class="ai">
        <AiSetup onSaved={() => (aiReady = aiConfigured())} />
      </div>
      <button type="button" class="btn wide" class:btn-primary={aiReady} data-autofocus onclick={finish}>{#if aiReady}<Icon name="play" size={16} />{/if}
        {aiReady ? '好了，开始吧' : '以后再说'}
      </button>
      <p class="note">
        {aiReady ? '已经配好。' : '跳过也没关系：用到 AI 的地方会告诉你配好后能做什么，随时可以去「设置 › AI」。'}
      </p>
    {/if}
  </div>
</div>

<style>
  .onboarding {
    position: fixed;
    inset: var(--titlebar-h, 0px) 0 0 0;
    z-index: 90;
    display: grid;
    place-items: center;
    padding: 24px 16px;
    overflow-y: auto;
    background: var(--mat-glow, transparent), var(--mat-wash, var(--paper));
  }

  .card {
    width: min(600px, 100%);
    display: flex;
    flex-direction: column;
    gap: 18px;
    padding: 32px;
    border-radius: var(--radius-card, 20px);
    background: var(--mat-fill, var(--paper-2));
    border: 1px solid var(--mat-edge, var(--rule));
    box-shadow: var(--mat-lift, var(--shadow-float));
    backdrop-filter: blur(22px);
    -webkit-backdrop-filter: blur(22px);
  }

  @supports (corner-shape: squircle) {
    .card {
      corner-shape: superellipse(1.6);
      border-radius: 30px;
    }
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 28px;
  }

  .brand {
    color: var(--green-700);
    font-weight: 700;
    letter-spacing: 0.03em;
    font-size: 13px;
  }

  .skip,
  .back {
    margin-left: auto;
    padding: 4px 10px;
    border-radius: var(--radius-control, 10px);
    color: var(--ink-3);
    font-size: 13px;
  }

  .back {
    margin-left: 0;
  }

  .skip:hover,
  .back:hover {
    background: var(--mat-well, var(--nav-hover));
    color: var(--ink);
  }

  h2 {
    margin: 0;
    font-size: clamp(22px, 3vw, 28px);
    line-height: 1.35;
    letter-spacing: -0.01em;
  }

  .paths {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .path {
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 100%;
    padding: 16px 18px;
    text-align: left;
    border-radius: var(--radius-control, 12px);
    background: var(--mat-fill-hover, var(--paper-2));
    border: 1px solid var(--mat-edge, var(--rule));
    box-shadow: 0 1px 2px rgba(19, 57, 106, 0.06);
    transition:
      transform var(--duration-fast, 180ms) var(--ease-out-spring, ease),
      border-color var(--duration-fast, 180ms) ease;
  }

  .path:hover {
    transform: translateY(-1px);
    border-color: color-mix(in srgb, var(--accent) 40%, transparent);
  }

  .path strong {
    font-size: 16px;
    color: var(--ink);
  }

  .path small {
    font-size: 13px;
    color: var(--ink-2);
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .seg {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .seg-btn {
    padding: 6px 14px;
    border-radius: 99px;
    font-size: 13px;
    background: var(--mat-well, var(--paper));
    color: var(--ink-2);
  }

  .seg-btn.is-active {
    background: var(--btn-bg);
    color: var(--btn-fg);
  }

  .wide {
    width: 100%;
    justify-content: center;
  }

  .error {
    margin: 0;
    color: var(--danger);
    font-size: 13px;
  }

  .note {
    margin: 0;
    font-size: 12.5px;
    color: var(--ink-3);
    line-height: 1.6;
  }

  .ai :global(.tile-card) {
    box-shadow: none;
  }

  @media (max-width: 520px) {
    .card {
      padding: 22px 18px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .path {
      transition: none;
    }

    .path:hover {
      transform: none;
    }
  }
</style>
