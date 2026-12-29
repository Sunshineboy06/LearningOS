<script module lang="ts">
  export type AudioRate = 0.75 | 1 | 1.25;
  export type MobileVoiceId = 'ljspeech' | 'joe';
</script>

<script lang="ts">
  import Icon from '../../../components/Icon.svelte';
  import { androidBridge } from '../../bridge';

  interface Props {
    playing?: boolean;
    rate?: AudioRate;
    sentenceLoop?: boolean;
    voice?: MobileVoiceId;
    joeAvailable?: boolean;
    title?: string;
    onToggle?: (playing: boolean) => void;
    onRateChange?: (rate: AudioRate) => void;
    onLoopChange?: (loop: boolean) => void;
    onVoiceChange?: (voice: MobileVoiceId) => void;
    onVoiceUnavailable?: (voice: MobileVoiceId) => void;
  }

  const RATES: AudioRate[] = [0.75, 1, 1.25];
  const RATE_LABELS: Record<AudioRate, string> = {
    0.75: '0.75x',
    1: '1.0x',
    1.25: '1.25x'
  };

  let {
    playing = $bindable(false),
    rate = $bindable<AudioRate>(1),
    sentenceLoop = $bindable(false),
    voice = $bindable<MobileVoiceId>('ljspeech'),
    joeAvailable = true,
    title = '',
    onToggle,
    onRateChange,
    onLoopChange,
    onVoiceChange,
    onVoiceUnavailable
  }: Props = $props();

  let joeNotice = $state('');

  function togglePlay() {
    playing = !playing;
    androidBridge.haptic('tap');
    onToggle?.(playing);
  }

  function pickRate(next: AudioRate) {
    if (next === rate) return;
    rate = next;
    androidBridge.haptic('selection');
    onRateChange?.(next);
  }

  function toggleLoop() {
    sentenceLoop = !sentenceLoop;
    androidBridge.haptic('toggle');
    onLoopChange?.(sentenceLoop);
  }

  function pickVoice(next: MobileVoiceId) {
    if (next === voice) return;
    if (next === 'joe' && !joeAvailable) {
      joeNotice = '未安装扩展男声 Joe，请先在扩展包中下载（约 60 MB）';
      androidBridge.haptic('error');
      onVoiceUnavailable?.(next);
      return;
    }
    voice = next;
    joeNotice = '';
    androidBridge.haptic('toggle');
    onVoiceChange?.(next);
  }
</script>

<section class="m-audio-thumb" aria-label="朗读音频控制条">
  {#if title}
    <div class="m-audio-title">
      <span class="m-audio-title-icon" aria-hidden="true">
        <Icon name="headphones" size={14} />
      </span>
      <span class="m-audio-title-text">{title}</span>
    </div>
  {/if}

  <div class="m-audio-main">
    <button
      type="button"
      class="m-audio-play m-pressable"
      class:is-playing={playing}
      aria-pressed={playing}
      aria-label={playing ? '暂停朗读' : '播放朗读'}
      onclick={togglePlay}
    >
      <span class="m-audio-ring" aria-hidden="true"></span>
      <span class="m-audio-glyph" aria-hidden="true">
        <Icon name={playing ? 'pause' : 'play'} size={20} />
      </span>
    </button>

    <div class="m-audio-controls">
      <div class="m-audio-row" role="group" aria-label="朗读语速">
        {#each RATES as item (item)}
          <button
            type="button"
            class="m-audio-pill m-pressable"
            class:is-active={rate === item}
            aria-pressed={rate === item}
            onclick={() => pickRate(item)}
          >
            {RATE_LABELS[item]}
          </button>
        {/each}
        <button
          type="button"
          class="m-audio-pill m-audio-loop m-pressable"
          class:is-active={sentenceLoop}
          aria-pressed={sentenceLoop}
          onclick={toggleLoop}
        >
          <Icon name="rotate" size={14} />
          <span>单句循环</span>
        </button>
      </div>

      <div class="m-audio-row m-audio-voice-row">
        <span class="m-audio-voice-label" aria-hidden="true">
          <Icon name="volume" size={14} />
        </span>
        <div class="m-audio-voices" role="group" aria-label="朗读音色">
          <button
            type="button"
            class="m-audio-voice m-pressable"
            class:is-active={voice === 'ljspeech'}
            aria-pressed={voice === 'ljspeech'}
            data-voice="ljspeech"
            onclick={() => pickVoice('ljspeech')}
          >
            LJSpeech <span class="m-audio-voice-tag">内置</span>
          </button>
          <button
            type="button"
            class="m-audio-voice m-pressable"
            class:is-active={voice === 'joe'}
            class:is-locked={!joeAvailable && voice !== 'joe'}
            aria-pressed={voice === 'joe'}
            data-voice="joe"
            onclick={() => pickVoice('joe')}
          >
            Joe <span class="m-audio-voice-tag">{joeAvailable ? '扩展' : '未安装'}</span>
          </button>
        </div>
      </div>
    </div>
  </div>

  {#if joeNotice}
    <p class="m-audio-notice" role="status">{joeNotice}</p>
  {/if}
</section>

<style>
  .m-audio-thumb {
    position: sticky;
    bottom: 0;
    z-index: 20;
    width: 100%;
    max-width: var(--m-measure-form);
    margin-inline: auto;
    padding: 16px var(--m-space-4) calc(var(--m-safe-bottom) + 16px);
    background:
      radial-gradient(80% 120% at 12% 0%, rgba(116, 186, 255, 0.16) 0%, rgba(116, 186, 255, 0) 70%),
      var(--m-surface);
    border-top: 1px solid var(--m-rule-soft);
    border-radius: var(--m-radius-lg) var(--m-radius-lg) 0 0;
    box-shadow: 0 -10px 28px rgba(19, 57, 106, 0.1);
  }

  .m-audio-title {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: var(--m-space-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-2);
    min-width: 0;
  }

  .m-audio-title-icon {
    flex-shrink: 0;
    color: var(--m-accent);
    display: inline-flex;
  }

  .m-audio-title-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .m-audio-main {
    display: flex;
    align-items: center;
    gap: var(--m-space-2);
  }

  .m-audio-play {
    position: relative;
    flex-shrink: 0;
    width: 56px;
    height: 56px;
    border: 1px solid rgba(255, 255, 255, 0.2);
    border-radius: 50%;
    background: var(--m-sky-hero);
    color: #ffffff;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    box-shadow: 0 8px 20px rgba(19, 57, 106, 0.28);
  }

  .m-audio-play:active {
    transform: scale(0.95);
  }

  .m-audio-ring {
    position: absolute;
    inset: -5px;
    border-radius: 50%;
    border: 2px dashed var(--m-accent-soft);
    pointer-events: none;
  }

  .m-audio-play.is-playing .m-audio-ring {
    border-top-color: transparent;
    border-right-color: var(--m-accent);
    animation: m-audio-ring-spin 5.6s linear infinite;
  }

  .m-audio-glyph {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    line-height: 0;
  }

  .m-audio-controls {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
  }

  .m-audio-row {
    display: flex;
    align-items: center;
    gap: var(--m-space-2);
    flex-wrap: wrap;
  }

  .m-audio-pill,
  .m-audio-voice {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 38px;
    padding: 8px;
    border: 1px solid var(--m-rule-soft);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .m-audio-pill:active,
  .m-audio-voice:active {
    transform: scale(0.96);
  }

  .m-audio-pill.is-active,
  .m-audio-voice.is-active {
    border-color: var(--m-accent);
    background: var(--m-accent-wash);
    color: var(--m-accent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--m-accent) 24%, transparent);
  }

  .m-audio-loop {
    color: var(--m-ink-2);
  }

  .m-audio-voice-row {
    gap: 8px;
  }

  .m-audio-voice-label {
    color: var(--m-ink-3);
    display: inline-flex;
  }

  .m-audio-voice.is-locked {
    opacity: 0.62;
  }

  .m-audio-voices {
    display: inline-flex;
    align-items: center;
    gap: var(--m-space-2);
    flex-wrap: wrap;
  }

  .m-audio-voice-tag {
    margin-left: 0;
    font-size: var(--m-type-meta);
    font-weight: 500;
    color: var(--m-ink-3);
  }

  .m-audio-voice.is-active .m-audio-voice-tag {
    color: var(--m-accent);
  }

  .m-audio-notice {
    margin: var(--m-space-2) 0 0;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    background: var(--m-warning-wash);
    font-size: var(--m-type-meta);
    color: var(--m-warning);
  }

  @keyframes m-audio-ring-spin {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-audio-play.is-playing .m-audio-ring {
      animation: none;
    }

    .m-audio-play:active,
    .m-audio-pill:active,
    .m-audio-voice:active {
      transform: none;
    }
  }
</style>
