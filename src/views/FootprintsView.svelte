<script lang="ts">
  import InquiryPane from '../components/footprints/InquiryPane.svelte';
  import InsightsPane from '../components/footprints/InsightsPane.svelte';
  import NotesPane from '../components/footprints/NotesPane.svelte';

  interface Props {
    tab: 'questions' | 'insights' | 'notes';
    noteId?: string;
    inquiryId?: string;
    onNavigate: (hash: string) => void;
    onOpenArticle: (id: string, page?: number) => void;
    onGoSettings: (focus?: 'ai') => void;
  }

  let { tab, noteId, inquiryId, onNavigate, onOpenArticle, onGoSettings }: Props = $props();

  const COPY = {
    questions: {
      title: '我的所有问题',
      sub: '跨课程、跨资料问过的每一个问题都在这里。点开能看到当时的回答，回到原来的页面，也能标记自己是否真的弄懂了。'
    },
    insights: {
      title: '洞察与成长',
      sub: '我是怎么学会的，又总在哪里卡住。只根据真实记录说话，数据少的时候保持安静。'
    },
    notes: {
      title: '知识库',
      sub: '我已经沉淀下来的东西。'
    }
  } as const;
</script>

<div class="v-page is-narrow footprints">
  {#if !noteId}
    <header class="v-head">
      <h1 class="v-title">{COPY[tab].title}</h1>
      <p class="v-sub">{COPY[tab].sub}</p>
    </header>
  {/if}

  {#if tab === 'questions'}
    <InquiryPane focusId={inquiryId} {onOpenArticle} {onNavigate} />
  {:else if tab === 'insights'}
    <InsightsPane {onNavigate} onGoSettings={() => onGoSettings('ai')} />
  {:else}
    <NotesPane {noteId} {onNavigate} />
  {/if}
</div>

<style>
  .footprints { max-width: 960px; }
</style>
