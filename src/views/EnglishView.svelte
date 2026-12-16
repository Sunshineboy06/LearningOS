<script lang="ts">
  import Guide from '../components/Guide.svelte';
  import ExpressionsPane from '../components/english/ExpressionsPane.svelte';
  import ListeningPane from '../components/english/ListeningPane.svelte';
  import SpeakingPane from '../components/english/SpeakingPane.svelte';
  import WritingPane from '../components/english/WritingPane.svelte';

  type Tab = 'writing' | 'translate' | 'speaking' | 'listening' | 'expressions';

  interface Props {
    tab?: Tab;
    onTabChange: (tab: Tab) => void;
    onOpenArticle: (id: string) => void;
    onGoSettings: (focus?: 'ai') => void;
  }

  let { tab = 'writing', onTabChange, onOpenArticle, onGoSettings }: Props = $props();

  const TABS: { id: Tab; label: string }[] = [
    { id: 'writing', label: '写作批改' },
    { id: 'translate', label: '汉译英' },
    { id: 'listening', label: '精听' },
    { id: 'speaking', label: '口语' },
    { id: 'expressions', label: '表达库' }
  ];
</script>

<div class="v-page is-narrow">
  <header class="v-head">
    <h1 class="v-title">英语训练 <Guide id={tab}/></h1>
    <p class="v-sub">读过的文章接着拿来听、写、说。每次练习都会留下证据，慢慢看清自己哪些真会了、总在哪里犯错。</p>
  </header>

  <div class="v-tabs" role="tablist" aria-label="训练类型">
    {#each TABS as t (t.id)}
      <button type="button" role="tab" class="v-tab" aria-selected={tab === t.id} onclick={() => onTabChange(t.id)}>{t.label}</button>
    {/each}
  </div>

  <div class="pane" role="tabpanel">
    {#if tab === 'writing'}
      <WritingPane kind="cet_writing" onGoSettings={() => onGoSettings('ai')} />
    {:else if tab === 'translate'}
      <WritingPane kind="zh_to_en" onGoSettings={() => onGoSettings('ai')} />
    {:else if tab === 'listening'}
      <ListeningPane {onOpenArticle} />
    {:else if tab === 'speaking'}
      <SpeakingPane />
    {:else}
      <ExpressionsPane />
    {/if}
  </div>
</div>

<style>
  .pane { margin-top: 20px; }
</style>
