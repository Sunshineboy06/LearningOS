<script lang="ts">
  import Icon from './Icon.svelte';
  import { onMount } from 'svelte';
  import { attachArticleOriginal, deleteArticle, getArticleReadability } from '../lib';

  let { id, onClose, hasText = false }: {
    id: string;
    onClose: (result: 'cancel' | 'deleted' | 'restored') => void;
    /** The material still has its extracted text: only the original file is missing, so no delete. */
    hasText?: boolean;
  } = $props();

  let dialog: HTMLDialogElement;
  let picker = $state<HTMLInputElement>();
  let busy = $state(false);
  let restored = $state(false);
  let confirming = $state(false);
  let message = $state('');

  onMount(() => {
    dialog.showModal();
    return () => dialog.close();
  });

  async function change(file?: File) {
    if (busy || restored || (!file && !confirming)) return;
    busy = true;
    message = '';
    try {
      if (file) {
        const { warnings } = await attachArticleOriginal(id, file);
        message = warnings.join(' ');
        restored = true;
      } else {
        if (await getArticleReadability(id) !== 'missing-original') {
          message = '这份资料已有内容，请刷新后查看。';
          return;
        }
        await deleteArticle(id);
        onClose('deleted');
      }
    } catch (err) {
      message = err instanceof Error ? err.message : '操作失败，请重试。';
    } finally {
      busy = false;
    }
  }
</script>

<dialog bind:this={dialog} aria-labelledby="original-title"
  oncancel={(e) => { e.preventDefault(); if (!busy) onClose(restored ? 'restored' : 'cancel'); }}
  ondragover={(e) => e.preventDefault()}
  ondrop={(e) => { e.preventDefault(); e.stopPropagation(); const file = e.dataTransfer?.files[0]; if (file) void change(file); }}>
  <h2 id="original-title">{restored ? '已补回原件' : confirming ? '移入回收站？' : hasText ? '补回原件，按原版阅读' : '这份资料缺原件'}</h2>
  {#if restored}
    <p>原来的进度、笔记和问答已保留。</p>
  {:else if hasText}
    <p>本机没有这份资料的原文件（通常是因为导入了不含原件的备份），所以现在只能显示提取出来的文字。选取同一份原文件，或拖到这里，就能按原版版式阅读。原来的进度、笔记、问答和对齐译文都会保留。</p>
  {:else if confirming}
    <p>这份资料将移入回收站，30 天内可以在设置中恢复。</p>
  {:else}
    <p>本机没有原件，通常是因为导入了不含原件的备份。请选取同一份原文件，或拖到这里。原来的进度、笔记和问答会保留。</p>
  {/if}
  {#if message}<p role="alert">{message}</p>{/if}
  <div>
    {#if restored}
      <button class="btn btn-primary" onclick={() => onClose('restored')}>完成</button>
    {:else}
      <input type="file" hidden bind:this={picker} onchange={() => { const f = picker?.files?.[0]; if (f) void change(f); if (picker) picker.value = ''; }}/>
      {#if !confirming}
        <button class="btn btn-primary" disabled={busy} onclick={() => picker?.click()}><Icon name="upload" size={16} />{busy ? '正在补回…' : '重新导入原件'}</button>
      {/if}
      {#if !hasText}
        <button class="btn" disabled={busy} onclick={() => confirming ? change() : (confirming = true)}><Icon name="trash" size={16} />{confirming ? '确认移入回收站' : '删除这份空资料'}</button>
      {/if}
      <button class="btn btn-ghost" disabled={busy} onclick={() => onClose('cancel')}>取消</button>
    {/if}
  </div>
</dialog>

<style>
  dialog { margin:auto; width:min(92vw,490px); background:var(--card); color:var(--ink); border:1px solid var(--rule); border-radius:20px; padding:26px; box-shadow:var(--shadow-card); }
  dialog::backdrop { background:#14272155; }
  h2 { font-size:20px; }
  p { color:var(--ink-2); line-height:1.8; margin:16px 0; overflow-wrap:anywhere; }
  div { display:flex; flex-wrap:wrap; gap:6px; }
</style>
