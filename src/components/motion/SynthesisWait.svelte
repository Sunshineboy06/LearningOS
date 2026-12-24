<script lang="ts">
  import TextShimmer from './TextShimmer.svelte';
  import { estimateSynthesisSeconds } from './synthesisEta';

  interface Props {
    text?: string;
    rate?: number;
    spinner?: boolean;
    class?: string;
  }

  let { text = '', rate = 1, spinner = false, class: className = '' }: Props = $props();

  const startedAt = Date.now();
  let now = $state(Date.now());
  const total = $derived(estimateSynthesisSeconds(text, rate));
  const remaining = $derived(Math.max(1, Math.ceil(total - Math.max(0, now - startedAt) / 1000)));
  const label = $derived(`正在合成语音，预计剩余约 ${remaining} 秒…`);

  $effect(() => {
    const timer = setInterval(() => {
      now = Date.now();
    }, 300);
    return () => clearInterval(timer);
  });
</script>

<span class="synthesis-wait {className}">
  {#if spinner}<span class="tts-spinner" aria-hidden="true"></span>{/if}
  <TextShimmer text={label} />
</span>

<style>
  .synthesis-wait {
    display: inline-flex;
    align-items: center;
  }

  .tts-spinner {
    display: inline-block;
    width: 12px;
    height: 12px;
    margin-right: 6px;
    border: 2px solid color-mix(in srgb, var(--green-700) 24%, transparent);
    border-top-color: var(--green-700);
    border-radius: 50%;
    animation: synthesis-spin 0.8s linear infinite;
  }

  @keyframes synthesis-spin {
    to {
      rotate: 360deg;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .tts-spinner {
      animation: none;
    }
  }
</style>