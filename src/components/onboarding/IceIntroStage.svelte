<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from '../Icon.svelte';
  import { perform } from '../ice/desk/wardrobeMotion';
  import { chooseSkin, generalSkins, preferences, type Choice } from '../ice/desk/petSkin';
  import {
    isIceVoiceMuted,
    isIceVoiceSupported,
    setIceVoiceMuted,
    speakIceLine,
    stopIceSpeech
  } from '../ice/iceVoice';

  import type { UiSkinId } from '../skin';
  import type { OnboardingMode } from './onboarding';

  interface Props {
    selectedSkin: Choice;
    onSelectSkin: (skin: Choice) => void;
    muted: boolean;
    onToggleMute: (nextMuted: boolean) => void;
    speaking: boolean;
    onSpeakingChange: (speaking: boolean) => void;
    mode?: OnboardingMode;
    uiSkin?: UiSkinId;
  }

  let {
    selectedSkin,
    onSelectSkin,
    muted,
    onToggleMute,
    speaking,
    onSpeakingChange,
    mode = 'new',
    uiSkin = 'atlas'
  }: Props = $props();

  const SKIN_ORDER: Choice[] = ['cloud', 'sakura', 'bear', 'penguin', 'space'];

  const SKIN_LINES: Record<Choice, { tag: string; line: string }> = {
    cloud: {
      tag: '软绵暖光',
      line: '软乎乎的云朵套装，最适合窝在书房里慢慢读书、理清思路啦。'
    },
    sakura: {
      tag: '花瓣轻舞',
      line: '花瓣飘下来了，在樱花穹顶下一起学习，心情也会变温柔呢。'
    },
    bear: {
      tag: '踏实陪伴',
      line: '变成小熊冰咯！遇到难啃的习题，我陪你一起一步步拆开。'
    },
    penguin: {
      tag: '轻快节奏',
      line: '哒哒——企鹅冰报到！今天也要保持轻快稳定的好节奏。'
    },
    space: {
      tag: '星际探索',
      line: '准备升空！不管多远的考试目标，我们一起慢慢靠近。'
    }
  };

  const INTRO_LINE_NEW = '嗨，初次见面！我是 Ice，以后读书、上课和备考，我都陪着你。先帮我挑一身顺眼的装扮吧？';
  const INTRO_LINE_RETURNING = '好久不见！我是 Ice，这次带着新装扮和新空间回来陪你啦。先帮我挑一身喜欢的装扮吧？';

  const voiceAvailable = isIceVoiceSupported();
  let currentLine = $state(INTRO_LINE_NEW);
  let visibleChars = $state(0);
  let performanceKey = $state(0);
  let performanceSkin = $state<Choice | null>(null);
  let reduceMotion = $state(false);
  let typeTimer: ReturnType<typeof setInterval> | null = null;
  let fallbackSpeakTimer: ReturnType<typeof setTimeout> | null = null;

  const displayedLine = $derived(
    reduceMotion || visibleChars >= currentLine.length
      ? currentLine
      : currentLine.slice(0, visibleChars)
  );

  function clearTimers() {
    if (typeTimer) {
      clearInterval(typeTimer);
      typeTimer = null;
    }
    if (fallbackSpeakTimer) {
      clearTimeout(fallbackSpeakTimer);
      fallbackSpeakTimer = null;
    }
  }

  function triggerPerformance(skin: Choice) {
    if (reduceMotion) {
      performanceSkin = null;
      return;
    }
    performanceKey += 1;
    performanceSkin = skin;
  }

  function presentLine(text: string, speakNow: boolean) {
    clearTimers();
    currentLine = text;
    if (reduceMotion) {
      visibleChars = text.length;
    } else {
      visibleChars = 0;
      typeTimer = setInterval(() => {
        visibleChars += 2;
        if (visibleChars >= text.length) {
          visibleChars = text.length;
          if (typeTimer) {
            clearInterval(typeTimer);
            typeTimer = null;
          }
        }
      }, 34);
    }

    if (!speakNow || muted) {
      stopIceSpeech();
      onSpeakingChange(false);
      return;
    }

    let started = false;
    const queued = speakIceLine(text, {
      onStart: () => {
        started = true;
        onSpeakingChange(true);
      },
      onEnd: () => {
        onSpeakingChange(false);
      }
    });

    if (queued) {
      // Visual pulse fallback if the OS has no local Chinese voice or autoplay is deferred.
      fallbackSpeakTimer = setTimeout(() => {
        if (!started) onSpeakingChange(false);
      }, 2600);
    } else {
      onSpeakingChange(false);
    }
  }

  function pickSkin(id: Choice) {
    chooseSkin(id);
    onSelectSkin(id);
    triggerPerformance(id);
    presentLine(SKIN_LINES[id].line, true);
  }

  function replayVoice() {
    if (muted) {
      const next = setIceVoiceMuted(false);
      onToggleMute(next);
    }
    triggerPerformance(selectedSkin);
    presentLine(currentLine, true);
  }

  function toggleMute() {
    const next = setIceVoiceMuted(!muted);
    onToggleMute(next);
    if (next) {
      onSpeakingChange(false);
    } else {
      triggerPerformance(selectedSkin);
      presentLine(currentLine, true);
    }
  }

  onMount(() => {
    reduceMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const initial = preferences().choice;
    if (initial !== selectedSkin) onSelectSkin(initial);

    // Kick off welcoming wave / outfit performance and intro greeting.
    const openingLine = mode === 'returning' ? INTRO_LINE_RETURNING : INTRO_LINE_NEW;
    triggerPerformance(initial);
    presentLine(openingLine, !isIceVoiceMuted());

    return () => {
      clearTimers();
      stopIceSpeech();
      onSpeakingChange(false);
    };
  });
</script>

<div class="ice-stage-wrap" class:is-classic-skin={uiSkin === 'classic'}>
  <div class="ice-showcase" class:is-speaking={speaking}>
    <div class="stage-aura" aria-hidden="true"></div>
    {#each [1, 2, 3, 4] as star (star)}
      <svg class="stage-glint star-{star}" viewBox="0 0 32 32" aria-hidden="true">
        <path
          d="M16 2 Q18 14 30 16 Q18 18 16 30 Q14 18 2 16 Q14 14 16 2Z"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linejoin="round"
        />
      </svg>
    {/each}
    <div class="stage-plinth" aria-hidden="true"></div>

    <div class="stage-figure" class:is-floating={!reduceMotion}>
      {#key `${selectedSkin}-${performanceKey}`}
        <img
          src={'./ice/skins/' + selectedSkin + '.webp'}
          alt={generalSkins[selectedSkin]}
          class="figure-img"
          class:is-cloud={selectedSkin === 'cloud'}
        />
        {#if performanceSkin === selectedSkin}
          <canvas
            class="figure-img figure-canvas"
            class:is-cloud={selectedSkin === 'cloud'}
            aria-hidden="true"
            data-ice-performance={selectedSkin}
            use:perform={{ skin: selectedSkin, finish: () => (performanceSkin = null) }}
          ></canvas>
        {/if}
      {/key}
    </div>

    <div class="stage-caption">
      <span class="stage-name">{generalSkins[selectedSkin]}</span>
      <span class="stage-tag">{SKIN_LINES[selectedSkin].tag}</span>
    </div>
  </div>

  <div class="ice-right">
    <div class="speech-bubble" role="status" aria-live="polite">
      <div class="speech-head">
        <span class="speech-speaker">
          <i class="speaker-dot" class:is-live={speaking} aria-hidden="true"></i>
          Ice
        </span>
        {#if voiceAvailable}
          <div class="voice-controls">
            <button
              type="button"
              class="voice-chip"
              title="再听一遍这句"
              aria-label="再听一遍 Ice 说话"
              onclick={replayVoice}
            >
              <span class="voice-bars" class:is-active={speaking} aria-hidden="true">
                <i></i><i></i><i></i>
              </span>
              <span>{speaking ? '正在说…' : '听她说'}</span>
            </button>
            <button
              type="button"
              class="voice-mute"
              aria-pressed={muted}
              title={muted ? '开启语音播报' : '暂时静音'}
              aria-label={muted ? '开启 Ice 语音' : '静音 Ice 语音'}
              onclick={toggleMute}
            >
              {muted ? '已静音' : '静音'}
            </button>
          </div>
        {/if}
      </div>
      <p class="speech-text">{displayedLine}</p>
    </div>

    <div class="outfit-section">
      <span class="outfit-label">点一套装扮，看小冰换装打招呼</span>
      <div class="outfit-grid" role="radiogroup" aria-label="选择 Ice 装扮">
        {#each SKIN_ORDER as id (id)}
          {@const active = selectedSkin === id}
          <button
            type="button"
            class="outfit-card"
            class:is-active={active}
            role="radio"
            aria-checked={active}
            data-ice-skin-option={id}
            data-autofocus={active ? true : undefined}
            onclick={() => pickSkin(id)}
          >
            <span class="outfit-thumb">
              <img src={'./ice/skins/' + id + '.webp'} alt="" aria-hidden="true" />
            </span>
            <span class="outfit-name">{generalSkins[id]}</span>
            {#if active}
              <span class="outfit-check" aria-hidden="true"><Icon name="check" size={11} /></span>
            {/if}
          </button>
        {/each}
      </div>
    </div>
  </div>
</div>

<style>
  .ice-stage-wrap {
    display: grid;
    grid-template-columns: 224px minmax(0, 1fr);
    gap: 18px;
    align-items: stretch;
  }

  .ice-showcase {
    position: relative;
    min-height: 256px;
    border-radius: 18px;
    padding: 14px 12px 12px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    overflow: hidden;
    border: 1px solid color-mix(in srgb, var(--primary, #17457a) 14%, transparent);
    background:
      radial-gradient(ellipse 80% 62% at 50% 42%, rgba(255, 255, 255, 0.92), rgba(226, 240, 255, 0.72) 62%, rgba(214, 232, 252, 0.56) 100%);
  }

  :global([data-theme='dark']) .ice-showcase {
    border-color: rgba(125, 211, 252, 0.16);
    background:
      radial-gradient(ellipse 78% 60% at 50% 42%, rgba(44, 72, 114, 0.52), rgba(20, 32, 50, 0.88) 72%, rgba(15, 23, 36, 0.96) 100%);
  }

  .ice-stage-wrap.is-classic-skin .ice-showcase {
    border-color: color-mix(in srgb, var(--green-700, #0f766e) 18%, transparent);
    background:
      radial-gradient(ellipse 84% 66% at 50% 34%, rgba(255, 255, 255, 0.94), rgba(224, 245, 255, 0.78) 58%, rgba(210, 238, 248, 0.64) 100%);
  }

  :global([data-theme='dark']) .ice-stage-wrap.is-classic-skin .ice-showcase {
    border-color: rgba(94, 234, 212, 0.18);
    background:
      radial-gradient(ellipse 78% 60% at 50% 42%, rgba(24, 74, 88, 0.48), rgba(16, 28, 42, 0.9) 74%, rgba(12, 20, 32, 0.96) 100%);
  }

  .ice-stage-wrap.is-classic-skin .speech-bubble {
    border-color: color-mix(in srgb, var(--green-700, #0f766e) 18%, transparent);
    background: color-mix(in srgb, var(--green-wash, #e8f5f2) 66%, var(--paper-2, #ffffff));
  }

  :global([data-theme='dark']) .ice-stage-wrap.is-classic-skin .speech-bubble {
    background: rgba(20, 40, 48, 0.86);
    border-color: rgba(94, 234, 212, 0.22);
  }

  .ice-stage-wrap.is-classic-skin .outfit-card.is-active {
    border-color: var(--green-700, #0f766e);
    background: color-mix(in srgb, var(--green-wash, #e8f5f2) 72%, var(--paper-2, #ffffff));
  }

  .ice-stage-wrap.is-classic-skin .outfit-check {
    background: var(--green-700, #0f766e);
  }

  .stage-aura {
    position: absolute;
    width: 158px;
    height: 158px;
    top: 26px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(125, 211, 252, 0.32), rgba(255, 198, 224, 0.16) 55%, transparent 74%);
    filter: blur(8px);
    transition: transform 320ms ease, opacity 320ms ease;
    pointer-events: none;
  }

  .ice-showcase.is-speaking .stage-aura {
    transform: scale(1.12);
    opacity: 0.96;
  }

  .stage-glint {
    position: absolute;
    width: 14px;
    height: 14px;
    color: color-mix(in srgb, var(--primary-mid, #2b7fff) 55%, #f5b971);
    opacity: 0.52;
    pointer-events: none;
    animation: glint-twinkle 3.6s ease-in-out infinite;
  }

  .star-1 { left: 22px; top: 26px; animation-delay: 0s; }
  .star-2 { right: 24px; top: 38px; width: 11px; height: 11px; animation-delay: 0.9s; }
  .star-3 { left: 28px; bottom: 68px; width: 10px; height: 10px; animation-delay: 1.7s; }
  .star-4 { right: 20px; bottom: 82px; width: 13px; height: 13px; animation-delay: 2.3s; }

  @keyframes glint-twinkle {
    0%, 100% { transform: scale(0.85) rotate(0deg); opacity: 0.35; }
    50% { transform: scale(1.15) rotate(12deg); opacity: 0.85; }
  }

  .stage-plinth {
    position: absolute;
    bottom: 42px;
    width: 128px;
    height: 22px;
    border-radius: 50%;
    background: radial-gradient(ellipse at center, rgba(23, 69, 122, 0.18), transparent 72%);
    pointer-events: none;
  }

  :global([data-theme='dark']) .stage-plinth {
    background: radial-gradient(ellipse at center, rgba(125, 211, 252, 0.22), transparent 72%);
  }

  .stage-figure {
    position: relative;
    width: 168px;
    height: 196px;
    display: grid;
    place-items: center;
    z-index: 1;
  }

  .stage-figure.is-floating {
    animation: ice-float 3.8s ease-in-out infinite;
  }

  @keyframes ice-float {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-5px); }
  }

  .figure-img {
    position: absolute;
    width: 152px;
    height: 176px;
    object-fit: contain;
    filter: drop-shadow(0 12px 20px rgba(17, 47, 88, 0.18));
    user-select: none;
    pointer-events: none;
  }

  .figure-img.is-cloud {
    height: 182px;
  }

  .figure-canvas {
    transform: scale(1.25);
  }

  .stage-caption {
    position: relative;
    z-index: 2;
    margin-top: 6px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 10px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.82);
    border: 1px solid color-mix(in srgb, var(--ink) 8%, transparent);
    backdrop-filter: blur(8px);
  }

  :global([data-theme='dark']) .stage-caption {
    background: rgba(15, 23, 36, 0.78);
    border-color: rgba(255, 255, 255, 0.12);
  }

  .stage-name {
    font-size: 12.5px;
    font-weight: 700;
    color: var(--ink);
  }

  .stage-tag {
    font-size: 11px;
    color: var(--green-700, #1e57a8);
  }

  .ice-right {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 14px;
    min-width: 0;
  }

  .speech-bubble {
    position: relative;
    padding: 13px 15px;
    border-radius: 16px;
    border: 1px solid color-mix(in srgb, var(--primary, #17457a) 16%, transparent);
    background: color-mix(in srgb, var(--primary-wash, #e6f0fe) 54%, var(--paper-2, #ffffff));
    display: flex;
    flex-direction: column;
    gap: 7px;
    min-height: 98px;
  }

  :global([data-theme='dark']) .speech-bubble {
    background: rgba(26, 39, 57, 0.9);
    border-color: rgba(125, 211, 252, 0.2);
  }

  .speech-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }

  .speech-speaker {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 700;
    color: var(--green-700, #1e57a8);
  }

  .speaker-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--primary-mid, #2b7fff);
    opacity: 0.7;
  }

  .speaker-dot.is-live {
    opacity: 1;
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--primary-mid, #2b7fff) 24%, transparent);
  }

  .voice-controls {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .voice-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 9px;
    border-radius: 999px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--green-700, #1e57a8);
    background: rgba(255, 255, 255, 0.8);
    border: 1px solid color-mix(in srgb, var(--primary, #17457a) 18%, transparent);
    transition: background-color 150ms ease, transform 150ms ease;
  }

  :global([data-theme='dark']) .voice-chip {
    background: rgba(15, 24, 38, 0.72);
    color: var(--color-cyan, #7dd3fc);
    border-color: rgba(125, 211, 252, 0.24);
  }

  .voice-chip:hover {
    background: rgba(255, 255, 255, 0.96);
    transform: translateY(-0.5px);
  }

  :global([data-theme='dark']) .voice-chip:hover {
    background: rgba(26, 42, 66, 0.92);
  }

  .voice-bars {
    display: inline-flex;
    align-items: flex-end;
    gap: 2px;
    height: 11px;
  }

  .voice-bars i {
    display: block;
    width: 2px;
    height: 4px;
    border-radius: 99px;
    background: currentColor;
  }

  .voice-bars i:nth-child(2) { height: 8px; }
  .voice-bars i:nth-child(3) { height: 5px; }

  .voice-bars.is-active i {
    animation: eq-bounce 680ms ease-in-out infinite;
  }
  .voice-bars.is-active i:nth-child(2) { animation-delay: 140ms; }
  .voice-bars.is-active i:nth-child(3) { animation-delay: 280ms; }

  @keyframes eq-bounce {
    0%, 100% { height: 3px; }
    50% { height: 11px; }
  }

  .voice-mute {
    font-size: 11.5px;
    color: var(--ink-3);
    padding: 3px 7px;
    border-radius: 8px;
  }

  .voice-mute:hover {
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 7%, transparent);
  }

  .speech-text {
    margin: 0;
    font-size: 14px;
    line-height: 1.65;
    color: var(--ink);
  }

  .outfit-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .outfit-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .outfit-grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
  }

  .outfit-card {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 8px 6px 8px;
    border-radius: 13px;
    border: 1.5px solid color-mix(in srgb, var(--ink) 10%, transparent);
    background: color-mix(in srgb, var(--paper-2, #ffffff) 90%, transparent);
    transition: transform 160ms ease, border-color 160ms ease, box-shadow 160ms ease;
  }

  :global([data-theme='dark']) .outfit-card {
    background: rgba(24, 34, 48, 0.85);
    border-color: rgba(255, 255, 255, 0.1);
  }

  .outfit-card:hover {
    transform: translateY(-2px);
    border-color: color-mix(in srgb, var(--primary, #17457a) 44%, transparent);
  }

  .outfit-card.is-active {
    border-color: var(--primary, #17457a);
    background: color-mix(in srgb, var(--primary-wash, #e6f0fe) 62%, var(--paper-2, #ffffff));
    box-shadow: 0 6px 18px -10px rgba(17, 47, 88, 0.34);
  }

  :global([data-theme='dark']) .outfit-card.is-active {
    border-color: var(--color-cyan, #7dd3fc);
    background: rgba(31, 50, 74, 0.94);
  }

  .outfit-thumb {
    width: 52px;
    height: 60px;
    display: grid;
    place-items: center;
  }

  .outfit-thumb img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    display: block;
  }

  .outfit-name {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink);
    white-space: nowrap;
  }

  .outfit-check {
    position: absolute;
    right: 5px;
    top: 5px;
    width: 17px;
    height: 17px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--primary, #17457a);
    color: #fff;
  }

  :global([data-theme='dark']) .outfit-check {
    background: var(--color-cyan, #7dd3fc);
    color: #0b1626;
  }

  @media (max-width: 680px) {
    .ice-stage-wrap {
      grid-template-columns: 1fr;
    }
    .ice-showcase {
      min-height: 204px;
    }
    .stage-figure {
      height: 150px;
    }
    .figure-img {
      height: 142px;
    }
    .outfit-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .stage-glint,
    .stage-figure.is-floating,
    .voice-bars.is-active i {
      animation: none;
    }
    .outfit-card,
    .voice-chip {
      transition: none;
    }
  }
</style>
