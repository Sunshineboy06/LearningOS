<script lang="ts">
  import Icon from '../components/Icon.svelte';
  import Guide from '../components/Guide.svelte';
  import type { ComponentProps } from 'svelte';
  import { getVocabPlan, getVocabToday, setVocabPlan, markNewWordLearned, speakWord, ttsSupported, type Rating, type ExamTag, type VocabToday } from '../lib';
  import { EXAM_LABELS } from '../components/format';
  import ReviewView from './ReviewView.svelte';

  let props: ComponentProps<typeof ReviewView> = $props();
  let learn = $state(false);
  let tag = $state<ExamTag>('cet4');
  let dailyNew = $state(10);
  let today = $state<VocabToday>();
  let current = $derived(today?.newWords[0]);
  let planChanged = $derived(today?.plan && (tag !== today.plan.tag || dailyNew !== today.plan.dailyNew));
  let revealed = $state(false);
  let error = $state('');
  let busy = $state(false);

  async function refresh(action: 'load' | 'save' | Rating) {
    if (busy) return;
    busy = true;
    error = '';
    try {
      if (action === 'save') {
        if (planChanged && !confirm('修改计划会重新安排今天的新词，已经学过的词会保留。继续吗？')) return;
        await setVocabPlan({tag, dailyNew});
      }
      else if (action === 'load') {
        const plan = await getVocabPlan();
        if (plan) { tag = plan.tag; dailyNew = plan.dailyNew; }
      } else if (current) {
        await markNewWordLearned(current.word, action);
        props.onReviewed();
      }
      revealed = false;
      today = await getVocabToday();
    } catch (e) { error = e instanceof Error ? e.message : '读取学习计划失败，请重试。'; }
    finally { busy = false; }
  }
</script>

<div class="page vocab">
  <header class="page-head"><h1 class="page-title">背单词 <Guide id="vocab"/></h1></header>
  <div class="v-tabs" role="tablist" aria-label="背单词">
    <button class="v-tab" aria-selected={!learn} role="tab" onclick={() => learn = false}>今日复习</button>
    <button class="v-tab" aria-selected={learn} role="tab" onclick={() => { learn = true; void refresh('load'); }}>学新词</button>
  </div>

  {#if learn}
    <form onsubmit={e => {e.preventDefault(); void refresh('save');}}>
      <label>考试词库
        <select bind:value={tag} disabled={busy}>
          {#each Object.entries(EXAM_LABELS) as [key,label]}<option value={key}>{label}</option>{/each}
        </select>
      </label>
      <label>每日新词 <input type="number" min="1" step="1" required bind:value={dailyNew} disabled={busy}/></label>
      <button class="btn btn-primary" disabled={busy}><Icon name="check" size={16} />保存计划</button>
    </form>
    {#if error}<p role="alert">{error} <button class="btn btn-sm" onclick={() => refresh('load')}><Icon name="rotate" size={16} />刷新计划</button></p>{/if}
    {#if today?.plan}
      <p class="v-hint">{EXAM_LABELS[today.plan.tag]} · 今日已学 {today.learnedToday} 词 · 剩余 {today.newWords.length} 词 · 待复习 {today.dueCount} 词</p>
      <article class="tile-card" aria-live="polite">
        {#if current}
          <h2 lang="en">{current.word}</h2>
          {#if current.entry.phonetic}<p>/{current.entry.phonetic}/</p>{/if}
          {#if ttsSupported()}<button class="btn btn-ghost" onclick={() => current && speakWord(current.word)}><Icon name="volume" size={16} />听发音</button>{/if}
          {#if current.example}
            <blockquote lang="en">{current.example.sentence}</blockquote>
            <button class="btn btn-ghost" onclick={() => current?.example && props.onOpenArticle(current.example.articleId)}>出自《{current.example.articleTitle}》</button>
          {/if}
          {#if revealed}
            {#each current.entry.senses as s}<p>{s.pos} {s.meaning}</p>{/each}
            <div class="ratings">
              {#each ['忘了','困难','记得','容易'] as label,i}
                <button class="btn" disabled={busy} onclick={() => refresh((i+1) as Rating)}>{label}</button>
              {/each}
            </div>
          {:else}
            <div><button class="btn btn-primary" disabled={busy} onclick={() => revealed = true}><Icon name="eye" size={16} />查看释义</button></div>
          {/if}
        {:else}
          <p>今天没有剩余新词了。</p><button class="btn" onclick={() => learn = false}><Icon name="review" size={16} />去复习</button>
        {/if}
      </article>
    {:else if !busy && !error}
      <p>保存计划后，从高频词开始学。每个新词评分后会自动加入复习。</p>
    {/if}
    {#if busy}<p role="status">正在准备新词…</p>{/if}
  {:else}
    <ReviewView {...props}/>
  {/if}
</div>

<style>
  .vocab { max-width:940px; margin:0 auto; padding:var(--page-top-pad,24px) var(--page-gutter,24px) 72px; }
  .page-head { margin-bottom:18px; }
  .page-title { font: 700 var(--page-title-size, 34px)/var(--page-title-line, 1.2) var(--font-display); }
  .v-tabs { margin-bottom:22px; }
  .vocab :global(h2.page-title) { font-size:22px; }
  .vocab :global(.page) { padding:0; }
  form, .ratings { display:flex; gap:14px; flex-wrap:wrap; align-items:center; margin:20px 0; }
  input,select { color:var(--ink); background:var(--card); padding:8px; border-radius:8px; border:1px solid var(--rule); }
  input { width:80px; }
  article { margin:18px auto; padding:clamp(18px,5vw,48px); text-align:center; }
  h2 { font:600 clamp(24px,4vw,44px) var(--font-display); overflow-wrap:anywhere; }
  article p,article div,blockquote { margin:16px 0; }
  blockquote { font:18px/1.7 var(--font-display); }
  .ratings { justify-content:center; }
</style>
