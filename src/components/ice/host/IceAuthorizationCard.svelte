<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Icon from '../../Icon.svelte';
  import type { IceAuthorizationDecision, IceAuthorizationRequest } from './types';

  interface Props {
    request: IceAuthorizationRequest;
    capabilityLabel?: string;
    /** Render inside a chat panel instead of as a full-window modal. */
    embedded?: boolean;
    onDecision: (decision: IceAuthorizationDecision) => void;
  }

  let { request, capabilityLabel = '', embedded = false, onDecision }: Props = $props();

  let cardEl = $state<HTMLElement | null>(null);
  let busy = $state(false);

  const PARAM_LABELS: Record<string, string> = {
    operation: '操作',
    path: '路径',
    destination: '目标路径',
    sourcePath: '源文件',
    outputPath: '输出路径',
    purpose: '用途',
    scope: '授权范围',
    preview: '内容预览',
    chars: '字数',
    summary: '改动摘要',
    content: '文件内容',
    diff: '改动说明',
    title: '名称',
    date: '日期',
    spaceIds: '关联课程',
    kind: '类型',
    markdown: '笔记内容',
    noteId: '笔记',
    spaceId: '课程',
    front: '正面',
    back: '背面',
    examPlanId: '考试',
    taskId: '任务',
    dueDate: '截止日期',
    enabled: '启用推送',
    sources: '来源',
    dailyLimit: '每日数量',
    memoryId: '记忆',
    conflictId: '冲突',
    resolution: '处理方式',
    target: '目标',
    message: '提示内容',
    manager: '包管理器',
    package: '依赖包',
    command: '执行命令'
  };

  const PARAM_ORDER = [
    'operation',
    'path',
    'purpose',
    'scope',
    'diff',
    'preview',
    'content',
    'title',
    'date',
    'spaceIds',
    'kind',
    'markdown',
    'front',
    'back',
    'query',
    'sources',
    'dailyLimit',
    'enabled'
  ];

  function displayValue(key: string, value: unknown): string {
    if (typeof value === 'string') {
      if (key === 'operation') {
        if (value === 'create') return '创建';
        if (value === 'edit') return '编辑';
        if (value === 'overwrite') return '覆盖';
        if (value === 'append') return '追加';
        if (value === 'move') return '移动 / 重命名';
        if (value === 'delete') return '删除';
        if (value === 'undo') return '撤销';
      }
      if (key === 'scope') {
        if (value === 'session') return '本次会话';
        if (value === 'once') return '仅本次';
      }
      if (key === 'kind') {
        if (value === 'quiz') return '小测';
        if (value === 'midterm') return '期中';
        if (value === 'final') return '期末';
        if (value === 'other') return '其他';
      }
      return value;
    }
    if (Array.isArray(value)) {
      return value
        .map((item) => (typeof item === 'string' ? item : JSON.stringify(item)))
        .join('、');
    }
    if (typeof value === 'boolean') return value ? '是' : '否';
    if (typeof value === 'number') return String(value);
    if (value === null || value === undefined) return '';
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  interface ParamRow {
    key: string;
    label: string;
    value: string;
  }

  let rows = $derived.by(() => {
    const params = request.params ?? {};
    const keys = Object.keys(params);
    const ordered = [
      ...PARAM_ORDER.filter((key) => keys.includes(key)),
      ...keys.filter((key) => !PARAM_ORDER.includes(key))
    ];
    const out: ParamRow[] = [];
    const seenValues = new Set<string>();
    for (const key of ordered) {
      const raw = params[key];
      const value = displayValue(key, raw);
      if (!value.trim()) continue;
      // files.request_permission sends preview = actual content, so content repeats preview.
      if (key === 'content' && typeof raw === 'string' && raw === params.preview) continue;
      const dedupeKey = `${key}:${value}`;
      if (seenValues.has(dedupeKey)) continue;
      seenValues.add(dedupeKey);
      out.push({
        key,
        label: PARAM_LABELS[key] ?? key,
        value
      });
    }
    return out;
  });

  onMount(() => {
    if (embedded) return;
    void tick().then(() => cardEl?.focus());
  });

  function decide(decision: IceAuthorizationDecision) {
    if (busy) return;
    busy = true;
    onDecision(decision);
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      decide({ approved: false, message: '已拒绝' });
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(
      cardEl?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey) {
      if (active === first || active === cardEl || !cardEl?.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last) {
      event.preventDefault();
      first.focus();
    }
  }
</script>

<div class="ice-auth-layer" class:is-embedded={embedded} data-ice-auth>
  {#if !embedded}
    <div
      class="ice-auth-backdrop"
      role="presentation"
      onclick={() => decide({ approved: false, message: '已拒绝' })}
    ></div>
  {/if}
  <div
    class="ice-auth-card"
    role="alertdialog"
    aria-modal={embedded ? undefined : 'true'}
    aria-labelledby="ice-auth-title"
    aria-describedby="ice-auth-desc"
    tabindex="-1"
    bind:this={cardEl}
    onkeydown={onKeydown}
  >
    <header class="auth-head">
      <span class="auth-mark" aria-hidden="true"><Icon name="sparkles" size={16} /></span>
      <div class="auth-head-text">
        <strong id="ice-auth-title">{request.title || '需要你的确认'}</strong>
        <span class="auth-cap">
          {capabilityLabel && capabilityLabel !== request.capability
            ? `${capabilityLabel} · ${request.capability}`
            : request.capability}
        </span>
      </div>
    </header>

    <div class="auth-params" aria-label="操作详情">
      {#if rows.length === 0}
        <p class="auth-empty">没有附加参数。</p>
      {:else}
        {#each rows as row (row.key)}
          <div class="auth-row" data-auth-key={row.key}>
            <span class="auth-key">{row.label}</span>
            <pre class="auth-val">{row.value}</pre>
          </div>
        {/each}
      {/if}
    </div>

    <p id="ice-auth-desc" class="auth-hint">
      只有你明确点击允许后 Ice 才会继续这一步；拒绝或关闭不会产生任何写入或修改。
    </p>

    <footer class="auth-actions">
      <button
        type="button"
        class="btn btn-ghost btn-sm"
        disabled={busy}
        onclick={() => decide({ approved: false, message: '已拒绝' })}
      >
        拒绝
      </button>
      <span class="auth-spacer"></span>
      <button
        type="button"
        class="btn btn-sm"
        disabled={busy}
        onclick={() => decide({ approved: true, scope: 'session' })}
      >
        允许本次会话
      </button>
      <button
        type="button"
        class="btn btn-primary btn-sm"
        disabled={busy}
        onclick={() => decide({ approved: true, scope: 'once' })}
      >
        允许本次
      </button>
    </footer>
  </div>
</div>

<style>
  .ice-auth-layer {
    position: fixed;
    inset: 0;
    z-index: 80;
    display: grid;
    place-items: center;
    padding: 16px;
    pointer-events: auto;
  }
  .ice-auth-backdrop {
    position: absolute;
    inset: 0;
    background: color-mix(in srgb, var(--ink, #101828) 22%, transparent);
    backdrop-filter: blur(2px);
    -webkit-backdrop-filter: blur(2px);
    pointer-events: auto;
  }
  .ice-auth-card {
    position: relative;
    width: min(460px, 100%);
    max-height: min(640px, calc(100dvh - 32px));
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 18px;
    border-radius: 20px;
    background: var(--card, #fff);
    color: var(--ink, #1c2430);
    border: 1px solid var(--rule, rgba(0, 0, 0, 0.12));
    box-shadow: 0 24px 60px -20px rgba(16, 32, 54, 0.45);
    overflow: hidden;
    pointer-events: auto;
  }
  .ice-auth-card:focus {
    outline: none;
  }
  .ice-auth-layer.is-embedded {
    position: relative;
    inset: auto;
    z-index: auto;
    display: block;
    padding: 0;
  }
  .is-embedded .ice-auth-card {
    width: 100%;
    max-height: none;
    padding: 12px;
    border-radius: 14px;
    background: var(--paper-2, #f7f8f7);
    box-shadow: none;
  }
  .auth-head {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }
  .auth-mark {
    width: 30px;
    height: 30px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    flex: none;
    background: var(--primary-wash, color-mix(in srgb, var(--green-700, #1d6b4f) 12%, transparent));
    color: var(--brass-ink, var(--green-700, #1d6b4f));
  }
  .auth-head-text {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .auth-head-text strong {
    font-size: 15px;
    font-weight: 700;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .auth-cap {
    font-size: 11.5px;
    color: var(--ink-3, #6b7280);
    overflow-wrap: anywhere;
  }
  .auth-params {
    display: flex;
    flex-direction: column;
    gap: 8px;
    overflow: auto;
    min-height: 0;
    padding: 10px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--ink, #1c2430) 4%, transparent);
  }
  .auth-row {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  .auth-key {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--ink-3, #6b7280);
    letter-spacing: 0.02em;
  }
  .auth-val {
    margin: 0;
    font-family: var(--sans, inherit);
    font-size: 13px;
    line-height: 1.55;
    color: var(--ink, #1c2430);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 170px;
    overflow: auto;
  }
  .auth-empty {
    margin: 0;
    font-size: 12.5px;
    color: var(--ink-3, #6b7280);
  }
  .auth-hint {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2, #475467);
  }
  .auth-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .auth-spacer {
    flex: 1;
  }
</style>
