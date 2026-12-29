<script lang="ts">
  import {
    generateInsights,
    getGrowthStories,
    insightReadiness,
    listInsights,
    listSpaces,
    onInquiriesChanged,
    onInsightsChanged,
    setInsightStatus,
    type BlindSpotInsight,
    type GrowthStory,
    type InsightEvidence,
    type InsightReadiness,
    type StudySpace
  } from '../../lib';
  import { aiReady } from '../aiReady';
  import { iceCue } from '../../iceVoiceEvents';
  import Icon from '../Icon.svelte';
  import { GAP_LABELS, shortDate } from './labels';

  interface Props {
    onNavigate: (hash: string) => void;
    onGoSettings: () => void;
  }

  let { onNavigate, onGoSettings }: Props = $props();

  let readiness = $state<InsightReadiness | null>(null);
  let insights = $state<BlindSpotInsight[]>([]);
  let stories = $state<GrowthStory[]>([]);
  let spaces = $state<StudySpace[]>([]);
  let spaceName = $state<Record<string, string>>({});
  let spaceFilter = $state('');
  let generating = $state(false);
  let error = $state('');

  async function refresh() {
    const filter = spaceFilter ? { spaceId: spaceFilter } : undefined;
    const [r, list, s, sp] = await Promise.all([
      insightReadiness(),
      listInsights(filter),
      getGrowthStories(12, filter),
      listSpaces()
    ]);
    readiness = r;
    insights = list.filter((i) => i.status !== 'dismissed');
    stories = s;
    spaces = sp;
    spaceName = Object.fromEntries(sp.map((x) => [x.id, x.name]));
  }

  $effect(() => {
    void spaceFilter;
    void refresh();
    iceCue('trace_05');
    const a = onInsightsChanged(() => void refresh());
    const b = onInquiriesChanged(() => void refresh());
    return () => {
      a();
      b();
    };
  });

  async function generate() {
    if (!aiReady()) {
      error = '跨课程洞察需要强推理模型，请先配置 AI。';
      return;
    }
    generating = true;
    error = '';
    try {
      const fresh = await generateInsights();
      if (fresh.length === 0) error = '这次没有找到站得住的共性问题，先不下结论。';
    } catch (e) {
      error = e instanceof Error ? e.message : '生成失败';
    } finally {
      generating = false;
    }
  }

  function evidenceLink(e: InsightEvidence): string | null {
    if (e.type === 'inquiry') return `/footprints?inquiry=${encodeURIComponent(e.id)}`;
    if (e.spaceId) return `/spaces/${encodeURIComponent(e.spaceId)}?tab=${e.type === 'wrong_question' ? 'wrongs' : 'knowledge'}`;
    return null;
  }
</script>

{#if spaces.length > 0}
  <div class="filter-bar">
    <label class="sr-only" for="insights-space-filter">按课程筛选</label>
    <select
      id="insights-space-filter"
      class="v-input narrow"
      value={spaceFilter}
      aria-label="按课程筛选"
      onchange={(e) => (spaceFilter = e.currentTarget.value)}
    >
      <option value="">全部课程</option>
      {#each spaces as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
    </select>
  </div>
{/if}

<section class="v-section first" data-tour="insights-list">
  <h2 class="v-section-title">盲区洞察 <small>只在证据足够时才说话</small></h2>
  {#if spaceFilter && insights.length === 0}
    <p class="quiet">这门课暂时还没有足够的证据形成盲区洞察。</p>
  {:else if readiness && !readiness.ready && insights.length === 0}
    <p class="quiet">
      目前有 {readiness.evidenceCount} 条可用的证据（分过类的问题、反复错的题、没听懂的标记），攒到 {readiness.needed} 条左右再看共性。
      数据少的时候硬下结论没有意义。
    </p>
  {:else}
    <div class="v-actions gen">
      <button type="button" class="btn btn-sm" disabled={generating || !readiness?.ready} onclick={generate}>
        <Icon name="brain" size={14} />{generating ? '正在梳理证据…' : '找找跨课程的共性卡点'}
      </button>
      <span class="v-hint">会调用强推理模型，只在你点的时候运行。</span>
      {#if !aiReady()}<button type="button" class="btn btn-sm btn-ghost" onclick={onGoSettings}><Icon name="settings" size={16} />配置 AI</button>{/if}
    </div>
  {/if}
  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}

  {#if insights.length > 0}
    <ul class="v-list">
      {#each insights as ins (ins.id)}
        <li class="insight">
          <div class="insight-head">
            <strong>{ins.title}</strong>
            <span class="v-chip">{GAP_LABELS[ins.gapKind]}</span>
            {#each ins.spaceIds as id (id)}{#if spaceName[id]}<span class="v-chip">{spaceName[id]}</span>{/if}{/each}
          </div>
          <p class="insight-summary">{ins.summary}</p>
          <details>
            <summary>依据（{ins.evidence.length} 条）</summary>
            <ul class="evidence">
              {#each ins.evidence as ev (ev.id)}
                {@const link = evidenceLink(ev)}
                <li>
                  <span class="v-hint">{shortDate(ev.at)}</span>
                  {#if link}<a href={`#${link}`} onclick={(e) => { e.preventDefault(); onNavigate(link); }}>{ev.text}</a>{:else}{ev.text}{/if}
                </li>
              {/each}
            </ul>
          </details>
          <div class="v-actions">
            {#if ins.status === 'candidate'}
              <button type="button" class="btn btn-sm" onclick={() => setInsightStatus(ins.id, 'confirmed')}><Icon name="check" size={16} />说得对</button>
            {:else}
              <span class="v-chip is-ok">已认可</span>
            {/if}
            <button type="button" class="btn btn-sm btn-ghost" onclick={() => setInsightStatus(ins.id, 'dismissed')}><Icon name="close" size={16} />不对，忽略</button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<section class="v-section">
  <h2 class="v-section-title">我是怎么学会的</h2>
  {#if stories.length === 0}
    <p class="quiet">等你把某道错题做对、把某个追问过的点真正弄懂，这里会记下那段「以前不会 → 追问与练习 → 现在独立做对」的过程。</p>
  {:else}
    <ol class="stories">
      {#each stories as story (story.id)}
        <li class="story">
          <h3>{story.title}{#if story.spaceId && spaceName[story.spaceId]}<small>{spaceName[story.spaceId]}</small>{/if}</h3>
          <ol class="arc">
            <li class="is-before"><span class="when">{shortDate(story.before.at)}</span>{story.before.text}</li>
            {#each story.steps as step, i (i)}
              <li><span class="when">{shortDate(step.at)}</span>{step.text}</li>
            {/each}
            <li class="is-after"><span class="when">{shortDate(story.after.at)}</span>{story.after.text}</li>
          </ol>
        </li>
      {/each}
    </ol>
  {/if}
</section>

<style>
  .filter-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 18px; }
  .filter-bar .narrow { width: auto; min-width: 140px; }
  .first { margin-top: 0; }
  .quiet { margin: 0; max-width: 62ch; font-size: 14px; line-height: 1.75; color: var(--ink-3); }
  .gen { margin: 0 0 12px; }
  .insight { padding: 16px 4px; display: flex; flex-direction: column; gap: 8px; }
  .insight-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .insight-head strong { font-size: 15.5px; color: var(--ink); }
  .insight-summary { margin: 0; font-size: 14px; line-height: 1.7; color: var(--ink-2); }
  details summary { cursor: pointer; font-size: 13px; color: var(--ink-3); }
  .evidence { margin: 8px 0 0; padding-left: 18px; font-size: 13.5px; line-height: 1.7; display: flex; flex-direction: column; gap: 4px; }
  .evidence .v-hint { margin-right: 8px; }
  .insight .v-actions { margin-top: 4px; }
  .stories { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 22px; }
  .story h3 { margin: 0 0 8px; font-size: 15px; display: flex; gap: 10px; align-items: baseline; }
  .story h3 small { font-size: 12px; font-weight: 500; color: var(--ink-3); }
  .arc { list-style: none; margin: 0; padding: 0 0 0 16px; border-left: 2px solid var(--rule); display: flex; flex-direction: column; gap: 6px; }
  .arc li { position: relative; font-size: 13.5px; line-height: 1.6; color: var(--ink-2); }
  .arc li::before { content: ''; position: absolute; left: -21px; top: 7px; width: 8px; height: 8px; border-radius: 50%; background: var(--rule); }
  .arc li.is-before::before { background: var(--phase-sunset-accent, #d9705a); }
  .arc li.is-after::before { background: var(--success, #2ba882); }
  .arc li.is-after { color: var(--ink); font-weight: 600; }
  .when { display: inline-block; min-width: 52px; margin-right: 8px; font-size: 12px; color: var(--ink-3); font-weight: 400; }
</style>
