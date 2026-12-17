<script lang="ts">
  import Icon from '../Icon.svelte';
  import { nextPracticePrompt, savePassageToShelf } from '../../lib';

  let { select }: { select: (id:string) => Promise<void> } = $props();
  let level = $state<'cet4'|'cet6'>('cet4');
  let busy = $state(false);
  let error = $state('');
  async function pick() {
    busy = true;
    error = '';
    try {
      const passage = await nextPracticePrompt({kind:'passage', level});
      const article = await savePassageToShelf(passage);
      await select(article.id);
    } catch (e) {
      error = e instanceof Error ? e.message : '短文加载失败，请重试。';
    } finally { busy = false; }
  }
</script>

<div class="v-actions">
  <select aria-label="短文难度" bind:value={level} disabled={busy}><option value="cet4">四级</option><option value="cet6">六级</option></select>
  <button type="button" class="btn btn-sm" disabled={busy} onclick={pick}><Icon name="sparkles" size={16} />来一篇短文</button>
  <span class="v-hint">内置原创，选用后自动加入书架</span>
</div>
{#if error}<p role="alert">{error}</p>{/if}
<style>
  .v-actions { margin:12px 0; }
  select { color:var(--ink); background:var(--card); padding:6px; border:1px solid var(--rule); border-radius:8px; }
</style>
