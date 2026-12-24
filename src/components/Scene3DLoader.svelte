<script lang="ts">
  import type { Scene3DSpec } from '../lib';
  interface Props {
    spec: Scene3DSpec;
    compact?: boolean;
  }
  let { spec, compact = false }: Props = $props();
</script>

{#await import('./Scene3DBlock.svelte')}
  <div class="scene-loading" role="status">正在准备三维场景…</div>
{:then module}
  <module.default {spec} {compact} />
{:catch}
  <div class="scene-loading" role="note">三维场景引擎加载失败，请刷新页面重试。</div>
{/await}

<style>
  .scene-loading {
    padding: 22px 14px;
    border: 1px dashed var(--rule, #dde2dc);
    border-radius: 12px;
    text-align: center;
    font-size: 12px;
    color: var(--ink-3, #667085);
    background: var(--card, #fff);
  }
</style>