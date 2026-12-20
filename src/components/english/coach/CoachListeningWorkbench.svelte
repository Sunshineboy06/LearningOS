<script lang="ts">
  import { onDestroy } from 'svelte';
  import Icon from '../../Icon.svelte';
  import {
    readAloud,
    stopSpeaking,
    type EnglishCoachMaterial,
    type ReadAloudController
  } from '../../../lib';
  import { dismissTtsPackPrompt, shouldShowTtsPackPromptNow } from '../../ttsPrompt';

  interface Props {
    material: EnglishCoachMaterial | null;
  }

  let { material }: Props = $props();

  let blocks = $derived((material?.blocks ?? []).filter((block) => block.text.trim().length > 0));
  let playing = $state(false);
  let paused = $state(false);
  let current = $state(-1);
  let showText = $state(false);
  let error = $state('');
  let showTtsPackPrompt = $state(false);
  let ttsPromptToken = 0;
  let controller: ReadAloudController | null = null;
  let destroyed = false;
  let materialKey = '';

  $effect(() => {
    const key = material ? `${material.id}:${material.blocks.map((block) => block.text).join('\u0001')}` : '';
    if (key === materialKey) return;
    materialKey = key;
    stopPlayback();
    showText = false;
    error = '';
  });

  onDestroy(() => {
    destroyed = true;
    stopPlayback();
  });

  function stopPlayback() {
    controller?.stop();
    controller = null;
    playing = false;
    paused = false;
    current = -1;
    stopSpeaking();
  }

  function play(startIndex = 0, single = false) {
    if (!material || blocks.length === 0) return;
    stopPlayback();
    error = '';
    const source = single
      ? (blocks[startIndex] ? [{ type: 'p' as const, text: blocks[startIndex].text }] : [])
      : blocks.map((block) => ({ type: 'p' as const, text: block.text }));
    if (!source.length) return;
    current = single ? startIndex : 0;
    playing = true;
    paused = false;
    try {
      controller = readAloud(
        source,
        0,
        {
          onBlock: (index) => {
            current = single ? startIndex : index;
          },
          onEnd: () => {
            controller = null;
            playing = false;
            paused = false;
            current = -1;
          },
          onError: (message) => {
            controller = null;
            playing = false;
            paused = false;
            current = -1;
            error = message || '朗读失败，请检查语音设置后重试。';
          }
        },
        1
      );
      void maybeShowTtsPackPrompt();
    } catch (caught) {
      controller = null;
      playing = false;
      paused = false;
      current = -1;
      error = caught instanceof Error && caught.message ? caught.message : '朗读失败，请检查语音设置后重试。';
    }
  }

  async function maybeShowTtsPackPrompt() {
    if (showTtsPackPrompt) return;
    const token = ++ttsPromptToken;
    const show = await shouldShowTtsPackPromptNow();
    if (token === ttsPromptToken) showTtsPackPrompt = show;
  }

  function closeTtsPackPrompt() {
    dismissTtsPackPrompt();
    ttsPromptToken++;
    showTtsPackPrompt = false;
  }

  function togglePause() {
    if (!controller) return;
    if (paused) {
      controller.resume();
      paused = false;
    } else {
      controller.pause();
      paused = true;
    }
  }

  function handleStop() {
    stopPlayback();
    if (!destroyed) error = '';
  }
</script>

<section class="listen-workbench" aria-label="听力材料">
  <header class="listen-head">
    <div>
      <h3>听这段材料</h3>
      <p class="v-hint">先盲听整段，再按需显示文字对照；可以整段播放、暂停或逐段精听。</p>
    </div>
    <div class="listen-actions">
      <button
        type="button"
        class="btn btn-sm btn-primary"
        disabled={blocks.length === 0 || playing}
        onclick={() => play(0, false)}
      >
        <Icon name="volume" size={15} />播放整段
      </button>
      <button type="button" class="btn btn-sm" disabled={!playing} onclick={togglePause}>
        <Icon name={paused ? 'play' : 'pause'} size={14} />{paused ? '继续' : '暂停'}
      </button>
      <button type="button" class="btn btn-sm" disabled={!playing} onclick={handleStop}>
        <Icon name="stop" size={14} />停止
      </button>
      <button
        type="button"
        class="btn btn-sm"
        aria-pressed={showText}
        disabled={blocks.length === 0}
        onclick={() => (showText = !showText)}
      >
        {showText ? '隐藏文字（盲听）' : '显示文字对照'}
      </button>
    </div>
  </header>

  {#if playing}
    <p class="v-hint listen-status" role="status">
      {paused ? '已暂停' : `正在播放第 ${Math.max(1, current + 1)} 段…`}
    </p>
  {/if}
  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}
  {#if showTtsPackPrompt}
    <div class="tts-pack-prompt" role="note">
      <span>当前使用系统语音，下载离线英语语音包后发音更清晰</span>
      <span class="tts-prompt-sep" aria-hidden="true">·</span>
      <a class="tts-prompt-link" href="#/settings?tab=reading">选择语音</a>
      <button
        type="button"
        class="tts-prompt-close"
        aria-label="关闭语音提示"
        title="不再提示"
        onclick={closeTtsPackPrompt}
      >×</button>
    </div>
  {/if}

  {#if material && blocks.length > 0}
    <div class="listen-list" aria-label="材料段落">
      {#each blocks as block, index (index)}
        <div
          class="listen-row"
          class:is-reading={playing && current === index}
          class:is-blind={!showText}
        >
          <div class="listen-row-main">
            <span class="listen-index">第 {index + 1} 段</span>
            {#if showText}
              <p class="listen-text" lang="en">{block.text}</p>
            {:else}
              <p class="listen-blind-hint v-hint">盲听模式 · 点击右侧按钮播放这一段</p>
            {/if}
          </div>
          <button
            type="button"
            class="btn btn-sm"
            disabled={playing}
            aria-label={`播放第 ${index + 1} 段`}
            onclick={() => play(index, true)}
          >
            <Icon name="volume" size={14} />播放本段
          </button>
        </div>
      {/each}
    </div>
  {:else}
    <p class="work-hint">还没有素材。先选一篇文章、粘贴一段文本，或告诉 Coach 想听的主题来生成一段材料。</p>
  {/if}
</section>

<style>
  .listen-workbench {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }

  .listen-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px 14px;
    flex-wrap: wrap;
  }

  .listen-head h3 {
    margin: 0 0 3px;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 700;
    color: var(--ink);
  }

  .listen-head p {
    margin: 0;
  }

  .listen-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    align-items: center;
  }

  .listen-status {
    margin: 0;
  }

  .tts-pack-prompt {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 8px;
    padding: 8px 11px;
    border: 1px dashed color-mix(in srgb, var(--accent) 32%, var(--rule));
    border-radius: 12px;
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 12.5px;
    line-height: 1.5;
  }

  .tts-prompt-sep { color: var(--ink-3); }
  .tts-prompt-link {
    color: var(--green-700);
    font-weight: 600;
    text-decoration: none;
  }
  .tts-prompt-link:hover { text-decoration: underline; }
  .tts-prompt-close {
    width: 22px;
    height: 22px;
    padding: 0;
    border-radius: 999px;
    color: var(--ink-3);
    font-size: 16px;
    line-height: 1;
  }
  .tts-prompt-close:hover {
    background: color-mix(in srgb, var(--ink) 8%, transparent);
    color: var(--ink);
  }
  .tts-prompt-close:focus-visible,
  .tts-prompt-link:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }

  .listen-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-height: 420px;
    overflow-y: auto;
  }

  .listen-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    padding: 11px 13px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--paper-2);
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .listen-row.is-reading {
    border-color: color-mix(in srgb, var(--green-700) 38%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 42%, var(--card));
  }

  .listen-row-main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .listen-index {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.03em;
    color: var(--green-700);
  }

  .listen-text {
    margin: 0;
    font-family: var(--font-display);
    font-size: 15px;
    line-height: 1.7;
    color: var(--ink);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .listen-blind-hint {
    margin: 0;
  }

  .listen-row > .btn {
    flex: none;
  }

  .work-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.65;
    color: var(--ink-3);
  }

  @media (max-width: 719px) {
    .listen-actions {
      width: 100%;
    }

    .listen-actions .btn {
      flex: 1 1 auto;
    }

    .listen-row {
      flex-direction: column;
      align-items: stretch;
    }

    .listen-row > .btn {
      align-self: flex-start;
    }
  }
</style>
