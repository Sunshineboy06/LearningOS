<script lang="ts">
  import { listDictionaryWords, saveWord, type ExamTag, type DictionaryWordPage, type DictEntry } from '../../lib';
  import { EXAM_LABELS } from '../format';

  let { marked }: {marked:Set<string>} = $props();
  const limit = 20;
  let tag = $state<ExamTag | ''>('cet4');
  let query = $state('');
  let offset = $state(0);
  let page = $state<DictionaryWordPage>();
  let saving = $state('');
  let error = $state('');

  $effect(() => {
    const options = {tag:tag || undefined, query:query.trim(), limit, offset};
    let active = true;
    page = undefined;
    error = '';
    const timer = setTimeout(async () => {
      try {
        const result = await listDictionaryWords(options);
        if (active) page = result;
      } catch { if (active) error = '词库加载失败，请稍后重试。'; }
    }, 140);
    return () => { active = false; clearTimeout(timer); };
  });

  async function mark(entry:DictEntry) {
    saving = entry.word;
    error = '';
    try {
      await saveWord(entry, {articleId:'', articleTitle:'词库', sentence:''});
    } catch { error = '标记失败，请重试。'; }
    finally { saving = ''; }
  }
</script>

<section aria-label="词库">
  <header>
    <h2>词库</h2>
    <select aria-label="考试标签" bind:value={tag} onchange={() => offset = 0}>
      <option value="">全部考试</option>
      {#each Object.entries(EXAM_LABELS) as [key,label]}<option value={key}>{label}</option>{/each}
    </select>
    <input type="search" aria-label="搜索词库" placeholder="搜索词库" bind:value={query} oninput={() => offset = 0}/>
  </header>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if page}
    <nav aria-label="词库分页">
      <span>共 {page.total} 词 {#if page.total} · 第 {offset/limit+1} / {Math.ceil(page.total/limit)} 页{/if}</span>
      <button class="btn btn-sm" disabled={!offset} onclick={() => offset -= limit}>上一页</button>
      <button class="btn btn-sm" disabled={offset + limit >= page.total} onclick={() => offset += limit}>下一页</button>
    </nav>
    {#each page.items as item (item.word)}
      {@const saved = marked.has(item.word.toLowerCase())}
      <div>
        <strong lang="en">{item.word}</strong>
        <span>{item.entry.senses.slice(0,2).map(s => s.meaning).join('、')}</span>
        <button class="btn btn-sm" disabled={saved || !!saving} onclick={() => mark(item.entry)}>{saved ? '已标记' : '收藏'}</button>
      </div>
    {:else}
      <p>没有匹配的词，试试其他考试或关键词。</p>
    {/each}
  {:else if !error}<p role="status">正在加载词库…</p>{/if}
</section>
<style>
  section { margin-top:32px; padding-top:24px; border-top:1px solid var(--rule); }
  header,nav,div { display:flex; flex-wrap:wrap; align-items:center; gap:10px; padding:10px 0; }
  div { border-top:1px solid var(--rule); }
  input,select { min-width:0; padding:8px; border:1px solid var(--rule); border-radius:10px; background:var(--card); color:inherit; }
  h2 { font-size:19px; margin-right:auto; }
  strong { flex:0 1 20%; font:600 17px var(--font-display); overflow-wrap:anywhere; }
  span { flex:1; color:var(--ink-2); font-size:14px; }
</style>
