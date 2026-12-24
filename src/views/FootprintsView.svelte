<script lang="ts">
  import Icon from '../components/Icon.svelte';
  import Guide from '../components/Guide.svelte';
  import { announceSubview } from '../components/tour/tour-events';
  import type { Feature } from '../components/tour/tours';
  import InquiryPane from '../components/footprints/InquiryPane.svelte';
  import InsightsPane from '../components/footprints/InsightsPane.svelte';
  import MemoriesPane from '../components/footprints/MemoriesPane.svelte';
  import NotesPane from '../components/footprints/NotesPane.svelte';

  interface Props {
    tab: 'questions' | 'insights' | 'notes' | 'memory' | 'timeline' | 'stats';
    spaceId?: string;
    noteId?: string;
    inquiryId?: string;
    /** W4: memory to highlight when coming from an AI answer. */
    memoryId?: string;
    /** Safe in-app path to return to from an opened note (e.g. /exam/<id>). */
    returnTo?: string;
    onNavigate: (hash: string) => void;
    onOpenArticle: (id: string, page?: number) => void;
    onGoSettings: (focus?: 'ai') => void;
  }

  let { tab, spaceId, noteId, inquiryId, memoryId, returnTo, onNavigate, onOpenArticle, onGoSettings }: Props = $props();

  const COPY = {
    questions: {
      title: '我的所有问题',
      sub: '默认展示知识卡点。快捷提问、画图等操作请求不会占用这里（除非你把它的回答标为没懂）；每条会带着当时问的那一段和回答，点开能回到原来的页面，也能标记自己是否真的弄懂了。'
    },
    insights: {
      title: '成长',
      sub: '我是怎么学会的，又总在哪里卡住。只根据真实记录说话，数据少的时候保持安静。'
    },
    notes: {
      title: '知识库',
      sub: '我已经沉淀下来的东西。'
    },
    timeline: {
      title: '时间线',
      sub: '按日期倒序记录阅读、摘录、闪卡复习、模考诊断与知识演进，点击任意足迹直达原位置。'
    },
    stats: {
      title: '学习数据',
      sub: '各课程的掌握度与薄弱点；学习趋势和学习周报收在「更多数据」里，需要时再展开。'
    },
    memory: {
      title: '学习记忆',
      sub: 'Ice 记住的偏好、课程与学习习惯；可以确认、修改或清除，也能从课程对话里提炼。'
    }
  } as const;

  let header = $derived(
    tab === 'questions' || tab === 'notes' || tab === 'timeline' || tab === 'stats' || tab === 'memory'
      ? COPY[tab]
      : COPY.insights
  );

  let subviewGuideId: Feature = $derived.by(() => {
    if (noteId) return 'noteEditor';
    if (tab === 'questions') return 'inquiry';
    if (tab === 'notes') return 'footprintsNotes';
    if (tab === 'memory') return 'footprintsMemory';
    if (tab === 'timeline') return 'footprintsTimeline';
    if (tab === 'stats') return 'footprintsStats';
    return 'footprintsInsights';
  });
  let lastSubviewGuideId = '';
  $effect(() => {
    const id = subviewGuideId;
    if (id === lastSubviewGuideId) return;
    lastSubviewGuideId = id;
    announceSubview(id);
  });
</script>

<div class="v-page is-narrow footprints" data-tour="footprints-page">
  {#if !noteId}
    <header class="v-head" data-tour="footprints-head">
      <h1 class="v-title">{header.title} <Guide id={subviewGuideId}/></h1>
      <p class="v-sub">{header.sub}</p>
    </header>
  {/if}

  {#if tab === 'questions'}
    <InquiryPane focusId={inquiryId} {onOpenArticle} {onNavigate} />
  {:else if tab === 'notes'}
    <NotesPane {noteId} {onNavigate} {returnTo} />
  {:else}
    <nav class="growth" aria-label="成长记录" data-tour="footprints-growth">
      <a class="btn btn-sm" href="#/footprints?tab=insights" aria-current={tab==='insights'?'page':undefined}><Icon name="analytics" size={16} />盲区洞察与学习过程</a>
      <a class="btn btn-sm" href="#/footprints?tab=memory" aria-current={tab==='memory'?'page':undefined}><Icon name="brain" size={16} />学习记忆</a>
      <a class="btn btn-sm" href="#/footprints?tab=timeline" aria-current={tab==='timeline'?'page':undefined}><Icon name="timeline" size={16} />时间线</a>
      <a class="btn btn-sm" href="#/footprints?tab=stats" aria-current={tab==='stats'?'page':undefined}><Icon name="analytics" size={16} />学习数据</a>
    </nav>
    {#if tab === 'memory'}
      <MemoriesPane {spaceId} focusId={memoryId} />
    {:else if tab === 'timeline'}
      {#await import('./TimelineView.svelte') then view}
        <view.default {onNavigate} />
      {/await}
    {:else if tab === 'stats'}
      <!-- B6: trend and accuracy, course mastery and the weekly report, moved here from the old statistics page. -->
      {#await import('./AnalyticsView.svelte') then view}
        <view.default part="growth" {onNavigate} />
      {/await}
    {:else}
      <InsightsPane {onNavigate} onGoSettings={() => onGoSettings('ai')} />
    {/if}
  {/if}
</div>

<style>
  .growth { display:flex; gap:8px; flex-wrap:wrap; margin-bottom:20px; }
  .growth a[aria-current] { background:var(--green-wash); color:var(--green-700); }
  .footprints { max-width: 960px; }
</style>
