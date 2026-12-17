<script lang="ts">
  import { listDictionaryWords, saveWord, speakWord, ttsSupported, type ExamTag, type DictionaryWordPage, type DictEntry } from '../../lib';
  type Sense = DictEntry['senses'][number];
  import { EXAM_LABELS } from '../format';
  import Icon from '../Icon.svelte';

  let { marked }: {marked:Set<string>} = $props();
  const limit = 20;
  let tag = $state<ExamTag | ''>('cet4');
  let query = $state('');
  let offset = $state(0);
  let page = $state<DictionaryWordPage>();
  let saving = $state('');
  let error = $state('');
  /** The one word whose detail row is open. */
  let open = $state('');

  $effect(() => {
    const options = {tag:tag || undefined, query:query.trim(), limit, offset};
    let active = true;
    page = undefined;
    error = '';
    open = '';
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

  // ---- display helpers (the dictionary data is shown as plain text, never as HTML) ----

  /** ECDICT leaves stray line-break escapes in a few meanings ("第一的\r"). */
  function clean(text:string) {
    return text.replace(/\\[rn]|[\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  }
  const DOMAIN = /^\[([^\]]{1,6})\]\s*/;
  interface Group { pos:string; meanings:string[] }
  interface Shaped { common:Group[]; domain:{label:string; meaning:string}[]; english:Group[] }

  function group(senses:Sense[] | undefined): Group[] {
    const out: Group[] = [];
    for (const s of senses ?? []) {
      const meaning = clean(s.meaning);
      if (!meaning) continue;
      const pos = (s.pos ?? '').trim();
      const last = out.find(g => g.pos === pos);
      if (last) last.meanings.push(meaning); else out.push({pos, meanings:[meaning]});
    }
    return out;
  }
  /** Common meanings by part of speech; specialist ones ("[计] 累加器") kept apart. */
  function shape(entry:DictEntry): Shaped {
    const common: Sense[] = [];
    const domain: Shaped['domain'] = [];
    for (const s of entry.senses) {
      const meaning = clean(s.meaning);
      const m = DOMAIN.exec(meaning);
      if (m) domain.push({label:m[1], meaning:meaning.slice(m[0].length)});
      else if (meaning) common.push({...s, meaning});
    }
    return {common:group(common), domain, english:group(entry.enSenses)};
  }
  function summary(entry:DictEntry) {
    const s = shape(entry);
    const lines = s.common.flatMap(g => g.meanings);
    return (lines.length ? lines : s.domain.map(d => d.meaning)).slice(0, 2).join('；');
  }
  function toggle(word:string) { open = open === word ? '' : word; }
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
      {@const isOpen = open === item.word}
      {@const detailId = 'dict-detail-' + item.word.replace(/[^a-z0-9]+/gi, '-')}
      <div class="row" class:open={isOpen}>
        <div class="row-head">
          <button class="row-toggle" aria-expanded={isOpen} aria-controls={detailId} onclick={() => toggle(item.word)}>
            <strong lang="en">{item.word}</strong>
            <span class="summary">{summary(item.entry)}</span>
            <span class="chev" aria-hidden="true">›</span>
          </button>
          <button class="btn btn-sm" disabled={saved || !!saving} onclick={() => mark(item.entry)}>{saved ? '已标记' : '收藏'}</button>
        </div>
        {#if isOpen}
          {@const s = shape(item.entry)}
          <div class="detail" id={detailId}>
            <div class="pron">
              {#if item.entry.phonetic}<span class="ipa" lang="en">/{item.entry.phonetic}/</span>{/if}
              {#if ttsSupported()}
                <button type="button" class="btn btn-sm speak" aria-label="播放 {item.word} 的发音" onclick={() => speakWord(item.word)}>
                  <Icon name="volume" size={15}/> 发音
                </button>
              {/if}
              {#if item.entry.tags.length}
                <span class="tags">{#each item.entry.tags as t}<em>{EXAM_LABELS[t] ?? t}</em>{/each}</span>
              {/if}
            </div>
            {#if s.common.length}
              <h3>中文释义</h3>
              <ul>
                {#each s.common as g}<li>{#if g.pos}<b lang="en">{g.pos}</b>{/if}<span>{g.meanings.join('；')}</span></li>{/each}
              </ul>
            {/if}
            {#if s.english.length}
              <h3>英文释义</h3>
              <ul lang="en">
                {#each s.english as g}
                  <li>{#if g.pos}<b>{g.pos}</b>{/if}<span>{#each g.meanings.slice(0, 3) as m, i}{i ? '; ' : ''}{m}{/each}</span></li>
                {/each}
              </ul>
            {/if}
            {#if s.domain.length}
              <details>
                <summary>专业释义（{s.domain.length}）</summary>
                <ul>{#each s.domain as d}<li><b>{d.label}</b><span>{d.meaning}</span></li>{/each}</ul>
              </details>
            {/if}
          </div>
        {/if}
      </div>
    {:else}
      <p>没有匹配的词，试试其他考试或关键词。</p>
    {/each}
  {:else if !error}<p role="status">正在加载词库…</p>{/if}
</section>
<style>
  section { margin-top:32px; padding-top:24px; border-top:1px solid var(--rule); }
  header,nav { display:flex; flex-wrap:wrap; align-items:center; gap:10px; padding:10px 0; }
  input,select { min-width:0; padding:8px; border:1px solid var(--rule); border-radius:10px; background:var(--card); color:inherit; }
  h2 { font-size:19px; margin-right:auto; }
  .row { border-top:1px solid var(--rule); }
  .row-head { display:flex; align-items:center; gap:10px; padding:6px 0; }
  .row-toggle {
    flex:1; min-width:0; display:flex; align-items:center; gap:10px; padding:6px 8px; margin-left:-8px;
    text-align:left; border-radius:10px; color:inherit;
  }
  .row-toggle:hover { background:var(--green-wash); }
  .row-toggle strong { flex:0 1 20%; font:600 17px var(--font-display); overflow-wrap:anywhere; }
  .summary { flex:1; min-width:0; color:var(--ink-2); font-size:14px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .chev { color:var(--ink-3); font-size:18px; line-height:1; }
  .open .chev { transform:rotate(90deg); }
  .detail { padding:4px 8px 16px; margin:0 0 8px; border-radius:12px; background:var(--card); }
  .pron { display:flex; flex-wrap:wrap; align-items:center; gap:10px; padding:10px 0 4px; }
  .ipa { font-size:15px; color:var(--ink-2); }
  .speak { display:inline-flex; align-items:center; gap:5px; }
  .tags { display:flex; flex-wrap:wrap; gap:6px; }
  .tags em { font-style:normal; font-size:12px; color:var(--accent); padding:2px 8px; border-radius:99px; background:color-mix(in srgb, var(--accent) 10%, transparent); }
  h3 { font-size:13px; color:var(--ink-3); font-weight:600; margin:12px 0 4px; }
  ul { list-style:none; padding:0; margin:0; display:grid; gap:4px; }
  li { display:flex; gap:10px; font-size:14px; line-height:1.6; }
  li b { flex:0 0 auto; min-width:2.6em; font-weight:600; font-style:italic; color:var(--ink-2); }
  li span { flex:1; min-width:0; }
  details { margin-top:12px; font-size:14px; }
  summary { cursor:pointer; color:var(--ink-3); font-size:13px; font-weight:600; }
  details ul { margin-top:6px; }
  details li b { font-style:normal; font-size:12px; }
  @media (prefers-reduced-motion:no-preference) {
    .chev { transition:transform .15s ease; }
    .detail { animation:detail-in .18s ease; }
    @keyframes detail-in { from { opacity:0; transform:translateY(-4px); } }
  }
</style>
