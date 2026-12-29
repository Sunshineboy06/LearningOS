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
    atlas?: boolean;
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

  let { atlas = false, tab, spaceId, noteId, inquiryId, memoryId, returnTo, onNavigate, onOpenArticle, onGoSettings }: Props = $props();

  const COPY = {
    questions: {
      title: '我的所有问题',
      sub: '跨资料与课程沉淀下的知识卡点，点开即可回到当时的原页面与完整对话。'
    },
    insights: {
      title: '成长',
      sub: '记录我是怎么学会的、又常在哪里卡住；只在证据充足时开口，数据少时保持安静。'
    },
    notes: {
      title: '知识库',
      sub: '整理学习笔记，随时回看出处。'
    },
    timeline: {
      title: '时间线',
      sub: '按日期倒序记录阅读、摘录、闪卡复习、模考诊断与知识演进，点按直达原位置。'
    },
    stats: {
      title: '学习数据',
      sub: '各课程的掌握度与薄弱点；趋势与周报安静收在「更多数据」里按需展开。'
    },
    memory: {
      title: '学习记忆',
      sub: 'Ice 在本地记住你的学习偏好、目标与易混点，随时可修改、锁定或停用。'
    }
  } as const;

  let isGrowthBranch = $derived(tab !== 'questions' && tab !== 'notes');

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
    <header class="v-head footprints-head" class:has-chapters={isGrowthBranch} data-tour="footprints-head">
      <div class="head-copy">
        <h1 class="v-title">{header.title} <Guide id={subviewGuideId} /></h1>
        <p class="v-sub">{header.sub}</p>
      </div>

      {#if isGrowthBranch}
        <nav class="chapter-nav" aria-label="成长记录" data-tour="footprints-growth">
          <div class="chapter-group" role="group" aria-label="认知与记忆">
            <a
              class="chapter-link"
              href="#/footprints?tab=insights"
              aria-current={tab === 'insights' ? 'page' : undefined}
            >
              <Icon name="sparkles" size={14} />
              <span>盲区与成长</span>
            </a>
            <a
              class="chapter-link"
              href="#/footprints?tab=memory"
              aria-current={tab === 'memory' ? 'page' : undefined}
            >
              <Icon name="brain" size={14} />
              <span>学习记忆</span>
            </a>
          </div>

          <span class="chapter-divider" aria-hidden="true"></span>

          <div class="chapter-group is-secondary" role="group" aria-label="历史档案">
            <a
              class="chapter-link"
              href="#/footprints?tab=timeline"
              aria-current={tab === 'timeline' ? 'page' : undefined}
            >
              <Icon name="timeline" size={14} />
              <span>时间线</span>
            </a>
            <a
              class="chapter-link"
              href="#/footprints?tab=stats"
              aria-current={tab === 'stats' ? 'page' : undefined}
            >
              <Icon name="analytics" size={14} />
              <span>学习数据</span>
            </a>
          </div>
        </nav>
      {/if}
    </header>
  {/if}

  {#if tab === 'questions'}
    <InquiryPane {atlas} focusId={inquiryId} {onOpenArticle} {onNavigate} />
  {:else if tab === 'notes'}
    <NotesPane {atlas} {noteId} {onNavigate} {returnTo} />
  {:else if tab === 'memory'}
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
</div>

<style>
  .footprints {
    max-width: var(--content-document);
  }
  .footprints-head {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-bottom: 22px;
  }
  .footprints-head.has-chapters {
    margin-bottom: 24px;
  }
  .head-copy {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .head-copy .v-sub {
    max-width: 68ch;
  }

  .chapter-nav {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    padding: 4px 0 0;
    border-bottom: 1px solid color-mix(in srgb, var(--rule) 75%, transparent);
  }
  .chapter-group {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
  }
  .chapter-divider {
    width: 1px;
    height: 14px;
    background: var(--rule);
    margin: 0 2px 6px;
  }

  .chapter-link {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px 10px;
    font-size: 13.5px;
    font-weight: 500;
    color: var(--ink-3);
    text-decoration: none;
    border-radius: 7px 7px 0 0;
    transition: color 150ms ease, background-color 150ms ease;
  }
  .chapter-link:hover {
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 4%, transparent);
  }
  .chapter-link[aria-current='page'] {
    color: var(--ink);
    font-weight: 600;
  }
  .chapter-link[aria-current='page']::after {
    content: '';
    position: absolute;
    left: 10px;
    right: 10px;
    bottom: -1px;
    height: 2px;
    border-radius: 2px;
    background: var(--green-700, #1e57a8);
  }
  .chapter-link:focus-visible {
    outline: 2px solid var(--color-cyan, #2b7fff);
    outline-offset: 2px;
  }

  @media (max-width: 600px) {
    .chapter-divider { display: none; }
    .chapter-nav { gap: 6px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .chapter-link { transition: none; }
  }
</style>
