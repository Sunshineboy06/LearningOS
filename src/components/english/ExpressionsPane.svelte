<script lang="ts">
  import {
    deleteExpression,
    getWordSkills,
    listExpressions,
    onEnglishChanged,
    saveExpression,
    type Expression,
    type SkillDimension,
    type WordSkills
  } from '../../lib';
  import Icon from '../Icon.svelte';

  interface Props {
    onPractice?: (prompt: string) => void;
  }

  let { onPractice }: Props = $props();

  const SOURCE_LABEL: Record<Expression['source'], string> = { writing: '写作', reading: '阅读', speaking: '口语', manual: '手动' };
  const DIMS: { id: SkillDimension; label: string }[] = [
    { id: 'read', label: '读' }, { id: 'listen', label: '听' }, { id: 'write', label: '写' }, { id: 'speak', label: '说' }
  ];

  let items = $state<Expression[]>([]);
  let skills = $state<Record<string, WordSkills>>({});
  let query = $state('');
  let text = $state('');
  let meaning = $state('');
  let example = $state('');
  let error = $state('');

  const PAGE = 60;
  let shown = $state(PAGE);
  let loadSeq = 0;

  async function loadSkills(list: Expression[], seq: number) {
    // Only rows on screen need evidence; rows without an entry yet render as "loading", not "none".
    const missing = list.filter((e) => !(e.id in skills));
    if (missing.length === 0) return;
    const pairs = await Promise.all(missing.map(async (e) => [e.id, await getWordSkills(e.text)] as const));
    if (seq !== loadSeq) return;
    skills = { ...skills, ...Object.fromEntries(pairs) };
  }

  async function refresh(resetSkills: boolean) {
    const seq = ++loadSeq;
    const list = await listExpressions(query);
    if (seq !== loadSeq) return;
    items = list;
    if (resetSkills) skills = {};
    await loadSkills(list.slice(0, shown), seq);
  }

  $effect(() => {
    void query;
    shown = PAGE;
    void refresh(false);
    return onEnglishChanged(() => void refresh(true));
  });

  let visible = $derived(items.slice(0, shown));

  function showMore() {
    shown += PAGE;
    void loadSkills(items.slice(0, shown), loadSeq);
  }

  async function add(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    try {
      await saveExpression({ text, meaning: meaning.trim() || undefined, example: example.trim() || undefined, source: 'manual' });
      text = meaning = example = '';
    } catch (err) {
      error = err instanceof Error ? err.message : '保存失败';
    }
  }
</script>

<p class="v-hint lead">
  积累的是能直接用的说法，不只是单词。每个表达会按「读 / 听 / 写 / 说」四个维度记录你真实用对的次数——在作文或口语里用上，才算真正会了。也可以直接对左侧 Coach 说「用我最近收藏的表达陪我练」。
</p>
{#if onPractice}
  <div class="practice-row">
    <button
      type="button"
      class="btn btn-sm btn-primary"
      onclick={() => onPractice?.('请用我最近收藏的表达陪我做一个输出练习：先给一个场景，让我试着造句。')}
    >
      <Icon name="sparkles" size={14} />让 Coach 带我练
    </button>
  </div>
{/if}

<form class="v-surface add" onsubmit={add} data-tour="english-expressions">
  <div class="v-form-grid">
    <label class="v-field">表达<input bind:value={text} placeholder="e.g. play a pivotal role in" required /></label>
    <label class="v-field">意思（可不填）<input bind:value={meaning} placeholder="在……中起关键作用" /></label>
    <label class="v-field wide">例句（可不填）<input bind:value={example} /></label>
  </div>
  <div class="v-actions"><button type="submit" class="btn btn-sm btn-primary"><Icon name="plus" size={13} />存入表达库</button></div>
</form>
{#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}

<input class="v-input search" type="search" bind:value={query} placeholder="搜表达" aria-label="搜索表达" />

{#if items.length === 0}
  <div class="v-empty">
    <strong>表达库还是空的</strong>
    批改作文时 AI 挑出的好表达、阅读时觉得地道的说法，都可以存到这里。
  </div>
{:else}
  <ul class="v-list" data-tour="english-expressions-list">
    {#each visible as e (e.id)}
      {@const s = skills[e.id]}
      <li class="expr">
        <div class="main">
          <span class="text">{e.text}</span>
          {#if e.meaning}<span class="meaning">{e.meaning}</span>{/if}
          {#if e.example}<span class="example">{e.example}</span>{/if}
        </div>
        <div class="dims" aria-label="四维掌握">
          {#each DIMS as d (d.id)}
            {@const lv = s?.[d.id]}
            <span class="dim" class:is-loading={!s} class:is-mid={lv?.level === 'working'} class:is-on={lv?.level === 'solid'}
              title={!s ? `${d.label}：正在读取记录` : lv && lv.evidence > 0 ? `${d.label}：用对 ${lv.correct} / ${lv.evidence} 次` : `${d.label}：还没有记录`}>{d.label}</span>
          {/each}
        </div>
        <span class="v-chip">{SOURCE_LABEL[e.source]}</span>
        {#if onPractice}
          <button
            type="button"
            class="btn btn-sm expr-practice"
            title={`用 ${e.text} 造句`}
            onclick={() => onPractice?.(`请让我用「${e.text}」造一个句子，并帮我判断是否自然。`)}
          >造句</button>
        {/if}
        <button type="button" class="icon-btn" aria-label="删除这个表达" onclick={() => deleteExpression(e.id)}><Icon name="trash" size={12} /></button>
      </li>
    {/each}
  </ul>
  {#if items.length > shown}
    <div class="v-actions more">
      <button type="button" class="btn btn-sm" onclick={showMore}><Icon name="eye" size={16} />再显示 {Math.min(PAGE, items.length - shown)} 条（共 {items.length} 条）</button>
    </div>
  {/if}
{/if}

<style>
  .lead { margin: 0 0 10px; max-width: 66ch; }
  .practice-row { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
  .expr-practice { padding: 2px 8px; font-size: 11.5px; color: var(--green-700); }
  .add { margin-bottom: 18px; }
  .search { max-width: 300px; margin-bottom: 8px; }
  .expr { display: flex; align-items: center; gap: 12px; padding: 12px 2px; }
  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .text { font-family: var(--font-reading, serif); font-size: 16px; color: var(--ink); }
  .meaning { font-size: 13.5px; color: var(--ink-2); }
  .example { font-family: var(--font-reading, serif); font-size: 13.5px; color: var(--ink-3); font-style: italic; }
  .dims { display: flex; gap: 3px; }
  .dim { width: 22px; height: 22px; display: grid; place-items: center; border-radius: 6px; font-size: 11.5px; border: 1px solid var(--rule); color: var(--ink-3); }
  .dim.is-loading { border-style: dashed; color: transparent; }
  .more { justify-content: center; margin-top: 10px; }
  .dim.is-mid { border-color: var(--success, #2ba882); color: var(--success, #1d6b48); }
  .dim.is-on { background: var(--success, #2ba882); border-color: transparent; color: #fff; }
</style>
