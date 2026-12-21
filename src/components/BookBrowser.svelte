<script lang="ts">
  import { openBookBrowser } from '../lib';
  let { term = '' }: { term?: string } = $props();
  let error = $state('');
  async function open() {
    error = '';
    try { await openBookBrowser(term); }
    catch { error = '无法打开找书窗口，请检查关键词或桌面版本。'; }
  }
</script>

<button type="button" class="btn btn-sm" title="打开 zh.z-library.sk，仅发送显示的检索词" onclick={open}>
  {term ? '在 Z-Library 搜索《' + term + '》' : '去 Z-Library 找书'} ↗
</button>
{#if error}<span role="alert">{error}</span>{/if}

<style>
  button { white-space:normal; overflow-wrap:anywhere; height:auto; max-width:100%; }
</style>
