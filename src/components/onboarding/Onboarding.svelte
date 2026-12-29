<script lang="ts">
  import Icon from '../Icon.svelte';
  import { onMount, tick } from 'svelte';
  import {
    createExamPlan,
    createSpace,
    listArticles,
    type ExamPlan
  } from '../../lib';
  import {
    getUiSkin,
    isAtlasSkinAvailable,
    setUiSkin,
    UI_SKIN_OPTIONS,
    type UiSkinId
  } from '../skin';
  import { chooseSkin, generalSkins, preferences, type Choice } from '../ice/desk/petSkin';
  import {
    isIceVoiceMuted,
    isIceVoiceSupported,
    setIceVoiceMuted,
    speakIceLine,
    stopIceSpeech
  } from '../ice/iceVoice';
  import IceIntroStage from './IceIntroStage.svelte';
  import { iceCue } from '../../iceVoiceEvents';
  import { isAndroidShellActive } from '../../android/platform';
  import { finishOnboarding, type OnboardingMode, type OnboardingPath } from './onboarding';

  interface Props {
    onNavigate: (hash: string) => void;
    onDone: () => void;
    mode?: OnboardingMode;
  }

  let { onNavigate, onDone, mode = 'new' }: Props = $props();

  type Step = 'android' | 'ice' | 'style' | 'choose' | 'course' | 'exam';
  const androidGuide = isAndroidShellActive();

  const KIND_OPTIONS: { id: ExamPlan['kind']; label: string }[] = [
    { id: 'quiz', label: '小测' },
    { id: 'midterm', label: '期中' },
    { id: 'final', label: '期末' },
    { id: 'other', label: '其他' }
  ];

  const STYLE_INTRO_LINE = '挑一间顺眼的学习空间吧，画境书房和晴空极简之后随时都能换。';
  const STYLE_PICK_LINES: Record<UiSkinId, string> = {
    atlas: '画境书房铺开了，六个空间都有各自的建筑光影呢。',
    classic: '晴空极简好清爽，四时天色看着就安心。'
  };
  const CHOOSE_INTRO_LINE = '准备就绪啦！告诉我你现在最想先做什么，我立刻带你过去。';

  const canChooseSkin = isAtlasSkinAvailable();
  const isReturning = $derived(mode === 'returning');
  const totalSteps = $derived(
    androidGuide ? 1 : isReturning ? (canChooseSkin ? 2 : 1) : (canChooseSkin ? 3 : 2)
  );
  const voiceAvailable = isIceVoiceSupported();

  let selectedIceSkin = $state<Choice>(preferences().choice);
  let selectedSkin = $state<UiSkinId>(getUiSkin());
  let step = $state<Step>(androidGuide ? 'android' : 'ice');
  let path = $state<OnboardingPath | undefined>(undefined);
  /** Where to land when the guide closes. */
  let target = $state<string | null>(null);

  let voiceMuted = $state(isIceVoiceMuted());
  let iceSpeaking = $state(false);
  let companionNote = $state(STYLE_INTRO_LINE);

  let courseName = $state('');
  let examKind = $state<ExamPlan['kind']>('final');
  let examDate = $state('');
  let pendingCourse: { id: string; name: string } | undefined;
  let busy = $state(false);
  let error = $state('');

  let dialogEl = $state<HTMLElement | null>(null);
  let overlayEl = $state<HTMLElement | null>(null);

  const activeSkinOption = $derived(
    UI_SKIN_OPTIONS.find((item) => item.id === selectedSkin) ?? UI_SKIN_OPTIONS[0]
  );

  onMount(() => {
    void focusStep();
    // Keep keyboard and screen-reader focus inside the guide: the rest of the shell goes inert,
    // except the desktop titlebar so the window can still be dragged, minimized, maximized or closed.
    const parent = overlayEl?.parentElement;
    const blocked = parent
      ? [...parent.children].filter(
          (el) => el !== overlayEl && !el.hasAttribute('inert') && !el.hasAttribute('data-window-chrome')
        )
      : [];
    for (const el of blocked) el.setAttribute('inert', '');
    return () => {
      stopIceSpeech();
      for (const el of blocked) el.removeAttribute('inert');
    };
  });

  async function focusStep() {
    await tick();
    dialogEl?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }

  function speakCompanion(text: string) {
    companionNote = text;
    if (voiceMuted) {
      stopIceSpeech();
      iceSpeaking = false;
      return;
    }
    speakIceLine(text, {
      onStart: () => (iceSpeaking = true),
      onEnd: () => (iceSpeaking = false)
    });
  }

  function go(next: Step) {
    error = '';
    stopIceSpeech();
    iceSpeaking = false;
    step = next;
    if (next === 'style') speakCompanion(STYLE_INTRO_LINE);
    else if (next === 'choose') speakCompanion(CHOOSE_INTRO_LINE);
    else if (next === 'course') iceCue('start_03');
    else if (next === 'exam') iceCue('start_05');
    void focusStep();
  }

  function confirmIce() {
    if (busy) return;
    chooseSkin(selectedIceSkin);
    if (canChooseSkin) go('style');
    else if (isReturning) finish();
    else go('choose');
  }

  function pickSkin(skin: UiSkinId) {
    if (busy) return;
    selectedSkin = setUiSkin(skin);
    speakCompanion(STYLE_PICK_LINES[selectedSkin]);
  }

  function confirmSkin() {
    if (busy) return;
    selectedSkin = setUiSkin(selectedSkin);
    if (isReturning) finish();
    else go('choose');
  }

  function toggleVoiceMute() {
    voiceMuted = setIceVoiceMuted(!voiceMuted);
    if (voiceMuted) {
      iceSpeaking = false;
    } else if (step === 'style' || step === 'choose') {
      speakCompanion(companionNote);
    }
  }

  async function chooseRead() {
    if (busy) return;
    busy = true;
    path = 'read';
    try {
      const sample = (await listArticles()).find((a) => a.kind === 'sample');
      target = sample ? `/read/${encodeURIComponent(sample.id)}` : '/reading';
      iceCue(sample ? 'start_01' : 'start_02');
    } catch {
      target = '/reading';
      iceCue('start_02');
    }
    finish();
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
      const space = pendingCourse?.name === name ? pendingCourse : await createSpace({ name });
      path = 'course';
      target = `/spaces/${encodeURIComponent(space.id)}?tab=materials`;
      iceCue('start_04');
      finish();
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
      iceCue('start_06');
      return;
    }
    busy = true;
    error = '';
    try {
      const space = pendingCourse?.name === name ? pendingCourse : await createSpace({ name });
      // Retrying an interrupted plan save must not create another course.
      pendingCourse = space;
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
      iceCue('start_07');
      finish();
    } catch (err) {
      error = err instanceof Error ? err.message : '创建失败，请稍后再试。';
    } finally {
      busy = false;
    }
  }

  function finish() {
    stopIceSpeech();
    iceSpeaking = false;
    iceCue(isReturning ? 'intro_05' : 'intro_04');
    chooseSkin(selectedIceSkin);
    if (canChooseSkin) setUiSkin(selectedSkin);
    finishOnboarding(path, target ?? undefined);
    onDone();
    if (target) onNavigate(target);
  }

  function handleKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || busy) return;
    event.preventDefault();
    if (step === 'android' || step === 'ice') finish();
    else if (step === 'style') go('ice');
    else if (step === 'choose') go(canChooseSkin ? 'style' : 'ice');
    else go('choose');
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div
  class="onboarding"
  class:is-preview-backdrop={canChooseSkin}
  class:is-classic-skin={selectedSkin === 'classic'}
  data-onboarding-mode={mode}
  data-onboarding-skin={selectedSkin}
  role="presentation"
  bind:this={overlayEl}
>
  <div
    class="card"
    class:is-wide={step === 'ice' || step === 'style'}
    role="dialog"
    aria-modal="true"
    aria-labelledby="onboarding-title"
    bind:this={dialogEl}
  >
    {#if step === 'android'}
      <header class="head">
        <div class="head-left">
          <span class="brand">Learning OS</span>
          <span class="step-pill">安卓版 · 快速开始</span>
        </div>
        <button type="button" class="skip" onclick={finish} disabled={busy}>跳过</button>
      </header>
      <div class="title-block">
        <h2 id="onboarding-title">欢迎使用 Learning OS</h2>
        <p class="subtitle">
          阅读、课程、英语和电脑伴侣同步都在这里。新版不再播放桌宠选择动画；有新版本时会推送应用更新提醒。
        </p>
      </div>
      <ul class="android-features">
        <li>
          <strong>今天</strong>
          <span>接着上次的进度继续学；电脑端生成的今日推送会汇总在这里，配对后自动同步。</span>
        </li>
        <li>
          <strong>课程与课堂</strong>
          <span>一键开课，实时录音转写、拍照板书，下课自动整理知识概览。</span>
        </li>
        <li>
          <strong>阅读与英语</strong>
          <span>书架分类、点词查词与 PDF/HTML 阅读；英语背词、双语精听、口语评测和 Coach 陪练。</span>
        </li>
        <li>
          <strong>Ice 与电脑伴侣</strong>
          <span>点或长按 Ice 球随时提问；到「电脑伴侣与同步」配对后，资料、词书进度和今日推送自动同步。</span>
        </li>
      </ul>
      <div class="style-actions">
        <button type="button" class="btn btn-primary wide" data-autofocus disabled={busy} onclick={finish}>
          <span>开始使用</span>
          <span aria-hidden="true">→</span>
        </button>
      </div>
    {:else if step === 'ice'}
      <header class="head">
        <div class="head-left">
          <span class="brand">Learning OS</span>
          <span class="step-pill" aria-label={`第 1 步，共 ${totalSteps} 步`}>
            1 / {totalSteps} · {isReturning ? '重新认识 Ice' : '认识 Ice'}
          </span>
        </div>
        <button type="button" class="skip" onclick={finish} disabled={busy}>跳过</button>
      </header>
      <div class="title-block">
        <h2 id="onboarding-title">{isReturning ? '好久不见，重新认识一下 Ice' : '初次见面，我是 Ice'}</h2>
        <p class="subtitle">
          {isReturning
            ? '这次我带着五套新装扮和两套空间氛围回来陪你学习，所有课程与资料都原封不动。先帮我挑一身顺眼的装扮吧。'
            : '我是你的学习管家，课堂笔记、英文精读、备考冲刺都能喊我。先帮我选一套喜欢的装扮吧。'}
        </p>
      </div>
      <IceIntroStage
        selectedSkin={selectedIceSkin}
        onSelectSkin={(skin) => (selectedIceSkin = skin)}
        muted={voiceMuted}
        onToggleMute={(next) => (voiceMuted = next)}
        speaking={iceSpeaking}
        onSpeakingChange={(next) => (iceSpeaking = next)}
        mode={mode}
        uiSkin={selectedSkin}
      />
      <div class="style-actions">
        <button type="button" class="btn btn-primary wide" disabled={busy} onclick={confirmIce}>
          <span>
            {isReturning && !canChooseSkin
              ? `就让「${generalSkins[selectedIceSkin]}」陪我，回到今天`
              : `就让「${generalSkins[selectedIceSkin]}」陪我，继续`}
          </span>
          <span aria-hidden="true">→</span>
        </button>
      </div>
      <p class="note">装扮保存在本机，之后在侧栏「Ice 形象」随时可换衣橱，也能开关桌面陪伴。</p>
    {:else if step === 'style'}
      <header class="head">
        <div class="head-left">
          <button type="button" class="back" disabled={busy} onclick={() => go('ice')}>‹ Ice 装扮</button>
          <span class="step-pill" aria-label={`第 2 步，共 ${totalSteps} 步`}>2 / {totalSteps} · 空间氛围</span>
        </div>
        <button type="button" class="skip" onclick={finish} disabled={busy}>跳过</button>
      </header>
      <div class="title-block">
        <h2 id="onboarding-title">再挑一间顺眼的学习空间</h2>
        <p class="subtitle">你选的风格会一并绑定界面氛围、下次启动画面与功能导览，之后在「设置 · 外观」随时可换。</p>
      </div>
      <div class="mini-ice-strip" role="status" aria-live="polite">
        <img class="mini-ice-avatar" src={'./ice/skins/' + selectedIceSkin + '.webp'} alt="" aria-hidden="true" />
        <span class="mini-ice-line">{companionNote}</span>
        {#if voiceAvailable}
          <button
            type="button"
            class="mini-voice-btn"
            aria-pressed={voiceMuted}
            onclick={toggleVoiceMute}
            title={voiceMuted ? '开启 Ice 语音' : '静音 Ice 语音'}
          >
            {voiceMuted ? '已静音' : iceSpeaking ? '播报中…' : '静音'}
          </button>
        {/if}
      </div>
      <div class="skin-grid" role="radiogroup" aria-label="选择学习空间风格">
        {#each UI_SKIN_OPTIONS as opt (opt.id)}
          {@const active = selectedSkin === opt.id}
          <button
            type="button"
            class="skin-card"
            class:is-active={active}
            role="radio"
            aria-checked={active}
            data-skin-option={opt.id}
            data-autofocus={active ? true : undefined}
            disabled={busy}
            onclick={() => pickSkin(opt.id)}
          >
            <div class="skin-preview" class:is-atlas={opt.id === 'atlas'} class:is-classic={opt.id === 'classic'}>
              <img src={opt.preview} alt="" aria-hidden="true" />
              <div class="skin-preview-scrim" aria-hidden="true"></div>
              <div class="skin-mock" aria-hidden="true">
                <span class="mock-rail">
                  <i></i><i></i><i></i>
                </span>
                <span class="mock-body">
                  <b class="mock-title"></b>
                  <span class="mock-cards">
                    <em></em><em></em>
                  </span>
                </span>
              </div>
              {#if opt.badge}
                <span class="skin-badge">{opt.badge}</span>
              {/if}
              {#if active}
                <span class="skin-check" aria-hidden="true"><Icon name="check" size={14} /></span>
              {/if}
            </div>
            <div class="skin-meta">
              <div class="skin-name-row">
                <strong>{opt.name}</strong>
              </div>
              <span class="skin-tagline">{opt.tagline}</span>
              <small>{opt.detail}</small>
            </div>
          </button>
        {/each}
      </div>
      <div class="style-actions">
        <button type="button" class="btn btn-primary wide" disabled={busy} onclick={confirmSkin}>
          <span>
            {isReturning
              ? `就用「${activeSkinOption.name}」，回到今天的学习`
              : `就用「${activeSkinOption.name}」，继续`}
          </span>
          <span aria-hidden="true">→</span>
        </button>
      </div>
      <p class="note">点上面的卡片会立即实时预览背后界面；无论选哪一种，学习数据与功能都完全一致。</p>
    {:else if step === 'choose'}
      <header class="head">
        <div class="head-left">
          <button type="button" class="back" disabled={busy} onclick={() => go(canChooseSkin ? 'style' : 'ice')}>
            {canChooseSkin ? '‹ 空间风格' : '‹ Ice 装扮'}
          </button>
          <span class="step-pill" aria-label={`第 ${totalSteps} 步，共 ${totalSteps} 步`}>
            {totalSteps} / {totalSteps} · 起步方式
          </span>
        </div>
        <button type="button" class="skip" onclick={finish} disabled={busy}>跳过</button>
      </header>
      <h2 id="onboarding-title">你现在最需要什么？</h2>
      <div class="mini-ice-strip" role="status" aria-live="polite">
        <img class="mini-ice-avatar" src={'./ice/skins/' + selectedIceSkin + '.webp'} alt="" aria-hidden="true" />
        <span class="mini-ice-line">{companionNote}</span>
        {#if voiceAvailable}
          <button
            type="button"
            class="mini-voice-btn"
            aria-pressed={voiceMuted}
            onclick={toggleVoiceMute}
            title={voiceMuted ? '开启 Ice 语音' : '静音 Ice 语音'}
          >
            {voiceMuted ? '已静音' : iceSpeaking ? '播报中…' : '静音'}
          </button>
        {/if}
      </div>
      <div class="paths">
        <button type="button" class="path" disabled={busy} data-autofocus onclick={() => void chooseRead()}>
          <strong>读英文材料 <span aria-hidden="true">→</span></strong>
          <small>打开一篇示例文章，点一个词试试。</small>
        </button>
        <button type="button" class="path" disabled={busy} onclick={() => go('course')}>
          <strong>跟一门课 <span aria-hidden="true">→</span></strong>
          <small>填个课程名，把第一份资料拖进来。</small>
        </button>
        <button type="button" class="path" disabled={busy} onclick={() => go('exam')}>
          <strong>快考试了 <span aria-hidden="true">→</span></strong>
          <small>选好考试日期，导入资料或添加习题。</small>
        </button>
      </div>
      <p class="note">只问这一次。选哪条都不影响其他功能，侧栏里随时都能去。</p>
    {:else if step === 'course'}
      <header class="head">
        <button type="button" class="back" disabled={busy} onclick={() => go('choose')}>‹ 返回</button>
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
        <button type="button" class="back" disabled={busy} onclick={() => go('choose')}>‹ 返回</button>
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
      <p class="note">创建后会进入备考页，可以导入课程资料、填写考试范围，或添加第一道题开始练习。不填范围默认整门课。</p>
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

  .onboarding.is-preview-backdrop {
    background: rgba(14, 24, 42, 0.24);
    backdrop-filter: blur(7px) saturate(1.1);
    -webkit-backdrop-filter: blur(7px) saturate(1.1);
  }

  :global([data-theme='dark']) .onboarding.is-preview-backdrop {
    background: rgba(6, 12, 22, 0.54);
  }

  .card {
    width: min(600px, 100%);
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 28px 32px;
    border-radius: var(--radius-card, 20px);
    border: 1px solid var(--mat-edge, var(--rule));
    box-shadow: var(--mat-lift, var(--shadow-float));
    background: color-mix(in srgb, var(--paper-2, var(--paper)) 94%, transparent);
    backdrop-filter: blur(18px) saturate(1.2);
    -webkit-backdrop-filter: blur(18px) saturate(1.2);
  }

  .card.is-wide {
    width: min(760px, 100%);
  }

  :global([data-theme='dark']) .card {
    background: rgba(20, 28, 39, 0.94);
    border-color: rgba(255, 255, 255, 0.12);
    box-shadow: 0 28px 72px -18px rgba(0, 0, 0, 0.72);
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
    gap: 10px;
    min-height: 28px;
  }

  .head-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .brand {
    color: var(--green-700);
    font-weight: 700;
    letter-spacing: 0.03em;
    font-size: 13px;
  }

  .step-pill {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-3);
    padding: 3px 9px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--ink) 6%, transparent);
    font-variant-numeric: tabular-nums;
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

  .title-block {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  h2 {
    margin: 0;
    font-size: clamp(22px, 3vw, 27px);
    line-height: 1.32;
    letter-spacing: -0.015em;
  }

  .subtitle {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .mini-ice-strip {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
    border-radius: 13px;
    border: 1px solid color-mix(in srgb, var(--primary, #17457a) 14%, transparent);
    background: color-mix(in srgb, var(--primary-wash, #e6f0fe) 52%, var(--paper-2, #ffffff));
  }

  :global([data-theme='dark']) .mini-ice-strip {
    background: rgba(26, 39, 57, 0.85);
    border-color: rgba(125, 211, 252, 0.18);
  }

  .mini-ice-avatar {
    width: 30px;
    height: 36px;
    object-fit: contain;
    flex: none;
  }

  .mini-ice-line {
    flex: 1;
    min-width: 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--ink);
  }

  .mini-voice-btn {
    flex: none;
    font-size: 11.5px;
    color: var(--green-700, #1e57a8);
    padding: 3px 9px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.72);
    border: 1px solid color-mix(in srgb, var(--primary, #17457a) 16%, transparent);
  }

  :global([data-theme='dark']) .mini-voice-btn {
    background: rgba(15, 24, 38, 0.72);
    color: var(--color-cyan, #7dd3fc);
    border-color: rgba(125, 211, 252, 0.22);
  }

  .skin-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }

  .skin-card {
    display: flex;
    flex-direction: column;
    padding: 10px;
    gap: 12px;
    text-align: left;
    border-radius: 18px;
    border: 1.5px solid color-mix(in srgb, var(--ink) 11%, transparent);
    background: color-mix(in srgb, var(--paper-2, #ffffff) 92%, transparent);
    box-shadow: 0 4px 16px -8px rgba(14, 34, 62, 0.14);
    transition:
      transform var(--duration-fast, 180ms) var(--ease-out-spring, ease),
      border-color var(--duration-fast, 180ms) ease,
      box-shadow var(--duration-fast, 180ms) ease;
  }

  :global([data-theme='dark']) .skin-card {
    background: rgba(26, 36, 49, 0.88);
    border-color: rgba(255, 255, 255, 0.12);
  }

  .skin-card:hover {
    transform: translateY(-2px);
    border-color: color-mix(in srgb, var(--primary, #17457a) 45%, transparent);
  }

  .skin-card.is-active {
    border-color: var(--primary, #17457a);
    box-shadow:
      0 0 0 3px color-mix(in srgb, var(--primary, #17457a) 16%, transparent),
      0 14px 30px -14px rgba(14, 42, 82, 0.34);
  }

  :global([data-theme='dark']) .skin-card.is-active {
    border-color: var(--color-cyan, #7dd3fc);
    box-shadow:
      0 0 0 3px rgba(125, 211, 252, 0.18),
      0 18px 36px -14px rgba(0, 0, 0, 0.6);
  }

  .skin-preview {
    position: relative;
    height: 140px;
    border-radius: 12px;
    overflow: hidden;
    background: #10243f;
  }

  .skin-preview img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center 26%;
    transition: transform 320ms ease;
  }

  .skin-preview.is-classic img {
    object-position: center top;
  }

  .skin-card:hover .skin-preview img {
    transform: scale(1.03);
  }

  .skin-preview-scrim {
    position: absolute;
    inset: 0;
    background: linear-gradient(180deg, rgba(10, 28, 56, 0.08) 0%, rgba(10, 28, 56, 0.34) 100%);
  }

  .skin-mock {
    position: absolute;
    inset: 14px 12px 10px;
    display: grid;
    grid-template-columns: 36px 1fr;
    gap: 8px;
    pointer-events: none;
  }

  .mock-rail {
    border-radius: 9px;
    padding: 8px 6px;
    background: rgba(255, 255, 255, 0.86);
    backdrop-filter: blur(8px);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .mock-rail i {
    display: block;
    height: 5px;
    border-radius: 99px;
    background: rgba(19, 57, 106, 0.24);
  }

  .mock-rail i:first-child {
    background: #17457a;
    opacity: 0.82;
  }

  .skin-preview.is-classic .mock-rail i:first-child {
    background: #0f766e;
  }

  .mock-body {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 8px;
  }

  .mock-title {
    display: block;
    width: 58%;
    height: 8px;
    border-radius: 99px;
    background: rgba(255, 255, 255, 0.92);
    box-shadow: 0 2px 8px rgba(8, 22, 44, 0.22);
  }

  .mock-cards {
    display: grid;
    grid-template-columns: 1.15fr 0.85fr;
    gap: 7px;
  }

  .mock-cards em {
    display: block;
    height: 44px;
    border-radius: 9px;
    background: rgba(255, 255, 255, 0.9);
    box-shadow: 0 6px 16px rgba(10, 26, 48, 0.18);
  }

  .skin-preview.is-classic .mock-cards em {
    background: rgba(255, 255, 255, 0.94);
  }

  .skin-badge {
    position: absolute;
    left: 10px;
    top: 10px;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    color: #fff;
    background: rgba(16, 44, 84, 0.72);
    backdrop-filter: blur(8px);
  }

  .skin-check {
    position: absolute;
    right: 10px;
    top: 10px;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--primary, #17457a);
    color: #fff;
    box-shadow: 0 4px 12px rgba(8, 22, 44, 0.34);
  }

  :global([data-theme='dark']) .skin-check {
    background: var(--color-cyan, #7dd3fc);
    color: #0b1626;
  }

  .skin-meta {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 0 6px 6px;
  }

  .skin-name-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .skin-meta strong {
    font-size: 16px;
    font-weight: 700;
    color: var(--ink);
  }

  .skin-tagline {
    font-size: 12px;
    font-weight: 600;
    color: var(--green-700, #1e57a8);
  }

  .skin-meta small {
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .style-actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .android-features {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .android-features li {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 12px 14px;
    border-radius: var(--radius-control, 12px);
    background: var(--mat-fill-hover, var(--paper-2));
    border: 1px solid var(--mat-edge, var(--rule));
  }

  .android-features strong {
    font-size: 14.5px;
    color: var(--ink);
  }

  .android-features span {
    font-size: 13px;
    line-height: 1.55;
    color: var(--ink-2);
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

  @media (max-width: 640px) {
    .skin-grid {
      grid-template-columns: 1fr;
    }
    .skin-preview {
      height: 120px;
    }
  }

  @media (max-width: 520px) {
    .card {
      padding: 22px 18px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .path,
    .skin-card,
    .skin-preview img {
      transition: none;
    }

    .path:hover,
    .skin-card:hover,
    .skin-card:hover .skin-preview img {
      transform: none;
    }
  }
</style>
