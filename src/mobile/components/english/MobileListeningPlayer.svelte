<script module lang="ts">
  export interface BilingualPair {
    en: string;
    zh: string;
  }
</script>

<script lang="ts">
  import Icon from '../../../components/Icon.svelte';
  import { androidBridge } from '../../bridge';
  import { prefersReducedMotion } from '../../theme/motion';
  import { splitBilingualPairs } from './MobileBilingualStream.svelte';

  const LOOP_RESTART_DELAY_MS = 220;
  const ADVANCE_DELAY_MS = 160;

  interface Props {
    pairs?: BilingualPair[];
    en?: string;
    zh?: string;
    activeIndex?: number;
    playing?: boolean;
    rate?: number;
    voiceId?: 'ljspeech' | 'joe';
    sentenceLoop?: boolean;
    autoAdvance?: boolean;
    autoScroll?: boolean;
    speakOnSelect?: boolean;
    label?: string;
    onSelectPair?: (index: number, pair: BilingualPair) => void;
  }

  let {
    pairs: pairsProp,
    en = '',
    zh = '',
    activeIndex = $bindable(0),
    playing = $bindable(false),
    rate = 1,
    voiceId = 'ljspeech',
    sentenceLoop = false,
    autoAdvance = true,
    autoScroll = true,
    speakOnSelect = true,
    label = '逐句精听',
    onSelectPair
  }: Props = $props();

  let viewportEl = $state<HTMLElement | null>(null);
  let notice = $state('');
  let speaking = $state(false);
  let replayNonce = $state(0);
  let speakToken = 0;
  let itemNodes: (HTMLElement | undefined)[] = [];

  let computedPairs = $derived.by<BilingualPair[]>(() => {
    if (pairsProp) return pairsProp;
    return splitBilingualPairs(en, zh);
  });

  $effect(() => {
    const len = computedPairs.length;
    if (len === 0) {
      if (activeIndex !== -1) activeIndex = -1;
      return;
    }
    if (activeIndex < 0) activeIndex = 0;
    else if (activeIndex >= len) activeIndex = len - 1;
  });

  $effect(() => {
    const isPlaying = playing;
    const index = activeIndex;
    const nonce = replayNonce;
    void nonce;
    const list = computedPairs;
    const currentRate = rate;
    const currentVoice = voiceId;
    const loop = sentenceLoop;
    const advance = autoAdvance;
    if (!isPlaying || index < 0 || index >= list.length) return;
    const text = (list[index]?.en ?? '').trim();
    if (!text) {
      queueMicrotask(() => {
        if (!playing) return;
        playing = false;
        notice = '当前句子暂无可朗读英文';
      });
      return;
    }

    const token = ++speakToken;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    notice = '';
    speaking = true;
    try {
      androidBridge.stopSpeaking();
    } catch {
      // 停止空闲的原生 TTS 引擎是安全的
    }

    void Promise.resolve(
      androidBridge.speakEnglish(text, { voiceId: currentVoice, rate: currentRate })
    )
      .then((res) => {
        if (cancelled || token !== speakToken) return;
        speaking = false;
        if (!res?.ok) {
          notice = res?.error || '当前环境暂不支持离线语音合成';
          androidBridge.haptic('error');
          playing = false;
          return;
        }
        if (loop) {
          timer = setTimeout(() => {
            timer = null;
            if (!cancelled && token === speakToken) replayNonce += 1;
          }, LOOP_RESTART_DELAY_MS);
        } else if (advance && index + 1 < list.length) {
          timer = setTimeout(() => {
            timer = null;
            if (!cancelled && token === speakToken) activeIndex = index + 1;
          }, ADVANCE_DELAY_MS);
        } else {
          playing = false;
        }
      })
      .catch((err: unknown) => {
        if (cancelled || token !== speakToken) return;
        speaking = false;
        notice = err instanceof Error && err.message ? err.message : '朗读失败';
        androidBridge.haptic('error');
        playing = false;
      });

    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
      speakToken += 1;
      speaking = false;
      try {
        androidBridge.stopSpeaking();
      } catch {
        // 停止空闲的原生 TTS 引擎是安全的
      }
    };
  });

  $effect(() => {
    const index = activeIndex;
    const count = computedPairs.length;
    const enabled = autoScroll;
    const viewport = viewportEl;
    void viewport;
    if (!enabled || index < 0 || index >= count) return;
    centerActive(index);
  });

  function trackItem(node: HTMLElement, index: number) {
    let currentIndex = index;
    itemNodes[currentIndex] = node;
    return {
      update(next: number) {
        if (next === currentIndex) return;
        if (itemNodes[currentIndex] === node) delete itemNodes[currentIndex];
        currentIndex = next;
        itemNodes[currentIndex] = node;
      },
      destroy() {
        if (itemNodes[currentIndex] === node) delete itemNodes[currentIndex];
      }
    };
  }

  function centerActive(index: number) {
    const el = itemNodes[index];
    if (!el) return;
    const behavior: ScrollBehavior = prefersReducedMotion() ? 'auto' : 'smooth';
    const vp = viewportEl;
    if (vp && typeof vp.scrollTo === 'function' && vp.clientHeight > 0) {
      const vpRect = vp.getBoundingClientRect();
      const itemRect = el.getBoundingClientRect();
      const delta = itemRect.top + itemRect.height / 2 - (vpRect.top + vp.clientHeight / 2);
      vp.scrollTo({ top: Math.max(0, vp.scrollTop + delta), behavior });
      return;
    }
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', behavior });
    }
  }

  function itemOpacity(i: number): number {
    if (activeIndex < 0) return 0.82;
    if (i === activeIndex) return 1;
    const dist = Math.abs(i - activeIndex);
    const base = i < activeIndex ? 0.6 : 0.52;
    return Math.max(0.24, base - (dist - 1) * 0.1);
  }

  function selectPair(i: number, pair: BilingualPair) {
    androidBridge.haptic('selection');
    onSelectPair?.(i, pair);
    if (!speakOnSelect) {
      activeIndex = i;
      return;
    }
    if (activeIndex === i && playing) {
      replayNonce += 1;
      return;
    }
    activeIndex = i;
    playing = true;
  }

  function togglePlay() {
    androidBridge.haptic('tap');
    if (playing) {
      playing = false;
      return;
    }
    if (activeIndex < 0 && computedPairs.length > 0) activeIndex = 0;
    playing = true;
  }
</script>

<section
  class="m-listening-player"
  aria-label={label}
  data-listening-player="true"
  data-active-index={activeIndex}
  data-playing={playing ? 'true' : 'false'}
>
  <header class="m-listening-head">
    <div class="m-listening-head-copy">
      <p class="m-listening-kicker">
        <Icon name="headphones" size={13} />
        {label}
      </p>
      <p class="m-listening-sub">
        {#if computedPairs.length > 0 && activeIndex >= 0}
          第 {Math.min(activeIndex + 1, computedPairs.length)} / {computedPairs.length} 句 · 点击任意一句立即跳播
        {:else}
          点击任意一句立即跳播
        {/if}
      </p>
    </div>
    <button
      type="button"
      class="m-listening-toggle m-pressable"
      class:is-playing={playing}
      data-listening-toggle="true"
      aria-pressed={playing}
      aria-label={playing ? '暂停逐句朗读' : '播放逐句朗读'}
      onclick={togglePlay}
    >
      <Icon name={playing ? 'pause' : 'play'} size={18} />
    </button>
  </header>

  {#if computedPairs.length === 0}
    <p class="m-listening-empty">暂无双语内容</p>
  {:else}
    <div class="m-listening-viewport" bind:this={viewportEl} data-listening-viewport="true">
      {#each computedPairs as pair, i (i)}
        <button
          type="button"
          class="m-listening-item m-pressable"
          class:is-active={activeIndex === i}
          class:is-playing={activeIndex === i && playing}
          data-sentence-index={i}
          data-active={activeIndex === i ? 'true' : 'false'}
          aria-current={activeIndex === i ? 'true' : undefined}
          style={`--m-item-opacity: ${itemOpacity(i)}`}
          use:trackItem={i}
          onclick={() => selectPair(i, pair)}
        >
          <span class="m-listening-meta" aria-hidden="true">
            <span class="m-listening-index">{String(i + 1).padStart(2, '0')}</span>
            {#if activeIndex === i && playing}
              <span class="m-listening-bars">
                <i></i>
                <i></i>
                <i></i>
              </span>
            {/if}
          </span>
          <span class="m-listening-en" lang="en">{pair.en || '（暂无英文原文）'}</span>
          <span class="m-listening-zh" lang="zh-CN">{pair.zh || '（暂无中文译文）'}</span>
        </button>
      {/each}
    </div>
  {/if}

  {#if notice}
    <p class="m-listening-notice" role="status">
      <Icon name="alert" size={15} />
      {notice}
    </p>
  {/if}
</section>

<style>
  .m-listening-player {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
    width: 100%;
    max-width: var(--m-measure-prose);
    margin-inline: auto;
  }

  .m-listening-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--m-space-2);
    padding-inline: var(--m-space-2);
  }

  .m-listening-head-copy {
    min-width: 0;
  }

  .m-listening-kicker {
    margin: 0;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: var(--m-type-meta);
    font-weight: 600;
    letter-spacing: 0.08em;
    color: var(--m-accent);
  }

  .m-listening-sub {
    margin: 0 0 0;
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
    line-height: 1.45;
  }

  .m-listening-toggle {
    flex-shrink: 0;
    width: var(--m-touch-comfort);
    height: var(--m-touch-comfort);
    padding: 0;
    border: none;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--m-sky-hero);
    color: #ffffff;
    box-shadow: 0 8px 20px rgba(19, 57, 106, 0.24);
    cursor: pointer;
  }

  .m-listening-toggle.is-playing {
    box-shadow:
      0 0 0 5px var(--m-accent-wash),
      0 8px 20px rgba(19, 57, 106, 0.24);
  }

  .m-listening-viewport {
    position: relative;
    height: clamp(300px, 50vh, 440px);
    padding-block: clamp(112px, 30vh, 168px);
    padding-inline: var(--m-space-2);
    overflow-y: auto;
    overscroll-behavior: contain;
    scroll-snap-type: y proximity;
    scrollbar-width: none;
    border: 1px solid var(--m-rule-soft);
    border-radius: var(--m-radius-lg);
    background:
      radial-gradient(80% 55% at 50% 0%, rgba(116, 186, 255, 0.14) 0%, rgba(116, 186, 255, 0) 72%),
      var(--m-surface);
    box-shadow: var(--m-card-shadow);
    -webkit-mask-image: linear-gradient(180deg, transparent 0%, #000 13%, #000 87%, transparent 100%);
    mask-image: linear-gradient(180deg, transparent 0%, #000 13%, #000 87%, transparent 100%);
  }

  .m-listening-viewport::-webkit-scrollbar {
    display: none;
  }

  .m-listening-item {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    margin: 0 0 var(--m-space-2);
    padding: var(--m-space-2) var(--m-space-4);
    border: 1px solid transparent;
    border-radius: var(--m-radius-md);
    background: transparent;
    color: var(--m-ink);
    text-align: left;
    cursor: pointer;
    scroll-snap-align: center;
    opacity: var(--m-item-opacity, 0.55);
    transform: scale(0.975);
    transform-origin: left center;
    transition:
      opacity 280ms ease,
      transform 320ms var(--m-ease-smooth),
      background-color 220ms ease,
      border-color 220ms ease,
      box-shadow 220ms ease;
  }

  .m-listening-item::before {
    content: '';
    position: absolute;
    left: 0;
    top: 50%;
    width: 3px;
    height: 56%;
    border-radius: var(--m-radius-pill);
    background: var(--m-accent);
    opacity: 0;
    transform: translateY(-50%) scaleY(0.4);
    transition:
      opacity 220ms ease,
      transform 320ms var(--m-ease-bouncy);
  }

  .m-listening-item:focus-visible {
    outline: 2px solid var(--m-accent);
    outline-offset: 2px;
  }

  .m-listening-item.is-active {
    opacity: 1;
    transform: scale(1.035);
    background: var(--m-surface-solid);
    border-color: var(--m-accent-soft);
    box-shadow: 0 10px 24px rgba(19, 57, 106, 0.1);
  }

  .m-listening-item.is-active::before {
    opacity: 1;
    transform: translateY(-50%) scaleY(1);
  }

  .m-listening-meta {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  .m-listening-index {
    font-size: var(--m-type-meta);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.06em;
    color: var(--m-ink-3);
  }

  .m-listening-item.is-active .m-listening-index {
    color: var(--m-accent);
  }

  .m-listening-bars {
    display: inline-flex;
    align-items: flex-end;
    gap: 8px;
    height: 12px;
  }

  .m-listening-bars i {
    display: block;
    width: 3px;
    height: 100%;
    border-radius: 2px;
    background: var(--m-accent);
    transform-origin: bottom center;
    animation: m-listening-bar 0.9s ease-in-out infinite;
  }

  .m-listening-bars i:nth-child(2) {
    animation-delay: 0.18s;
  }

  .m-listening-bars i:nth-child(3) {
    animation-delay: 0.36s;
  }

  .m-listening-en {
    font-size: var(--m-type-body);
    font-weight: 600;
    line-height: 1.58;
    color: var(--m-ink);
    overflow-wrap: anywhere;
    transition:
      font-size 240ms var(--m-ease-smooth),
      color 220ms ease;
  }

  .m-listening-item.is-active .m-listening-en {
    font-size: var(--m-type-title);
    font-weight: 600;
    color: var(--m-primary);
  }

  .m-listening-zh {
    font-size: var(--m-type-meta);
    line-height: 1.58;
    color: var(--m-ink-2);
    overflow-wrap: anywhere;
    transition: color 220ms ease;
  }

  .m-listening-item.is-active .m-listening-zh {
    color: var(--m-ink);
  }

  .m-listening-empty {
    margin: 0;
    padding: var(--m-space-6);
    border-radius: var(--m-radius-md);
    background: var(--m-surface-soft);
    color: var(--m-ink-3);
    text-align: center;
  }

  .m-listening-notice {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    padding: 8px;
    border-radius: var(--m-radius-md);
    background: var(--m-warning-wash);
    color: var(--m-warning);
    font-size: var(--m-type-meta);
    line-height: 1.5;
  }

  @keyframes m-listening-bar {
    0%,
    100% {
      transform: scaleY(0.35);
    }
    50% {
      transform: scaleY(1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-listening-item,
    .m-listening-en,
    .m-listening-zh,
    .m-listening-item::before,
    .m-listening-toggle {
      transition: none;
    }

    .m-listening-bars i {
      animation: none;
    }
  }
</style>
