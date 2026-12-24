<script lang="ts">
  // Course-scoped memory tab. Keeps the original hero flow (extract candidates from this course's
  // conversations + AI status) and delegates the memory center (confirmed / candidates / archived /
  // conflicts / behavior data management) to the shared, scoped MemoryCenter component.
  import Icon from '../Icon.svelte';
  import MemoryCenter from '../memory/MemoryCenter.svelte';
  import { memoryCenterApi } from '../memory/api';
  import type { AnalyzeSpaceMemoriesResult } from '../../lib';

  interface Props {
    spaceId: string;
    onChanged?: () => void;
  }

  let { spaceId, onChanged }: Props = $props();

  let analyzing = $state(false);
  let analyzeBanner = $state<{ ok: boolean; text: string } | null>(null);
  let errorMsg = $state('');
  let refreshKey = $state(0);
  let hasAi = $derived(memoryCenterApi.aiConfigured?.() ?? false);

  async function handleAnalyzeChats() {
    if (analyzing) return;
    analyzing = true;
    errorMsg = '';
    analyzeBanner = null;
    try {
      const analyze = memoryCenterApi.analyzeSpaceMemories;
      if (!analyze) {
        errorMsg = '当前版本暂不支持从对话提炼候选记忆。';
        return;
      }
      const res: AnalyzeSpaceMemoriesResult = await analyze(spaceId);
      analyzeBanner = { ok: res.ok, text: res.message };
      refreshKey += 1;
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '提炼候选记忆失败';
    } finally {
      analyzing = false;
    }
  }
</script>

<div class="memory-tab">
  <section class="memory-hero tile-card" aria-label="长期记忆管理控制台">
    <div class="hero-top">
      <div>
        <h2 class="section-title">跨会话长期记忆沉淀</h2>
        <p class="section-desc">
          沉淀本课程的学习偏好、身份背景、易混概念、专业术语与目标。已确认记忆由系统提供给伴学、规划、考试冲刺与英语教练，并在「画像」页签汇总。
        </p>
      </div>
      <div class="hero-actions">
        <button type="button" class="btn btn-accent btn-sm" disabled={analyzing} onclick={handleAnalyzeChats}>
          <Icon name="sparkles" size={15} />
          {analyzing ? '提炼分析中…' : '从本课程对话提炼候选记忆'}
        </button>
      </div>
    </div>
    <div class="hero-footnote">
      <span class="ai-status" class:is-ready={hasAi}>
        {hasAi ? 'AI 记忆提炼已就绪' : '还没配好 AI。可以用账号登录，也可以自己填 API Key；仍可手动录入与冲突检测'}
      </span>
    </div>
  </section>

  {#if analyzeBanner}
    <div class="alert" class:alert-success={analyzeBanner.ok} role="status">
      <span>{analyzeBanner.text}</span>
      <button type="button" class="dismiss-btn" aria-label="关闭提示" onclick={() => (analyzeBanner = null)}>
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}
  {#if errorMsg}
    <div class="alert alert-error" role="alert">
      <span>{errorMsg}</span>
      <button type="button" class="dismiss-btn" aria-label="关闭错误" onclick={() => (errorMsg = '')}>
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}

  <MemoryCenter
    api={memoryCenterApi}
    mode="space"
    {spaceId}
    {onChanged}
    heading={null}
    {refreshKey}
  />
</div>

<style>
  .memory-tab { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
  .memory-hero { display: flex; flex-direction: column; gap: 12px; padding: 16px 18px; min-width: 0; }
  .hero-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }
  .section-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }
  .section-desc { margin: 5px 0 0; font-size: 13px; color: var(--ink-2); line-height: 1.6; }
  .hero-actions { display: flex; gap: 8px; flex-wrap: wrap; }
  .hero-footnote {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding-top: 10px;
    border-top: 1px solid var(--rule);
    font-size: 12px;
    color: var(--ink-2);
  }
  .ai-status {
    padding: 2px 9px;
    border-radius: 99px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    color: var(--ink-3);
  }
  .ai-status.is-ready {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 30%, transparent);
    color: var(--green-800);
  }
  .alert {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin: 0;
  }
  .dismiss-btn { color: var(--ink-3); display: inline-flex; padding: 4px; border-radius: 6px; }
  .memory-tab :is(button):focus-visible { outline: 2px solid var(--color-cyan, #2b7fff); outline-offset: 2px; }
  @media (prefers-reduced-motion: reduce) {
    .memory-tab :is(button) { transition: none; }
  }
</style>
