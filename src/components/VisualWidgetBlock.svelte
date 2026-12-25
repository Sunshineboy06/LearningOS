<script lang="ts">
  import { onMount } from 'svelte';
  import {
    buildVisualSandboxDoc,
    type VisualSpec,
    type VisualThemeMode
  } from '../lib';

  interface Props {
    spec: VisualSpec;
    compact?: boolean;
  }

  let { spec, compact = false }: Props = $props();

  const instanceId = `lov_${Math.random().toString(36).slice(2, 10)}`;

  function detectTheme(): VisualThemeMode {
    if (typeof document === 'undefined') return 'light';
    const explicit = document.documentElement.dataset.theme;
    if (explicit === 'dark') return 'dark';
    if (explicit === 'light') return 'light';
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  }

  let theme = $state<VisualThemeMode>(detectTheme());
  let frameEl = $state<HTMLIFrameElement | null>(null);
  let modalFrameEl = $state<HTMLIFrameElement | null>(null);
  let height = $state<number>(420);
  let expanded = $state(false);
  let showSource = $state(false);
  let runtimeError = $state<string | null>(null);
  let exporting = $state(false);
  let exportStatus = $state<string | null>(null);
  let copiedSource = $state(false);
  let statusTimer: ReturnType<typeof setTimeout> | null = null;

  // Build srcdoc once per spec + compact change; live theme changes flow via postMessage
  // so interactive animation / slider state inside the sandbox is preserved on theme toggle.
  const initialTheme = detectTheme();
  let srcdoc = $derived(
    buildVisualSandboxDoc(spec, {
      instanceId,
      theme: initialTheme,
      compact
    })
  );
  let modalSrcdoc = $derived(
    expanded
      ? buildVisualSandboxDoc(spec, {
          instanceId: `${instanceId}_modal`,
          theme,
          compact: false
        })
      : ''
  );

  function postToFrame(target: HTMLIFrameElement | null, id: string, payload: Record<string, unknown>) {
    try {
      target?.contentWindow?.postMessage({ id, ...payload }, '*');
    } catch {
      // Sandboxed frame not ready yet
    }
  }

  function showHint(text: string) {
    exportStatus = text;
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
      exportStatus = null;
    }, 2200);
  }

  function downloadDataUrl(url: string, ext: 'png' | 'svg') {
    const base = (spec.title || '交互图解').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || '交互图解';
    const a = document.createElement('a');
    a.href = url;
    a.download = `${base}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function requestExport() {
    if (exporting) return;
    exporting = true;
    const reqId = `snap_${Date.now()}`;
    postToFrame(frameEl, instanceId, { type: 'lo-visual:snapshot', requestId: reqId });
    setTimeout(() => {
      if (exporting) {
        exporting = false;
        showHint('导出超时');
      }
    }, 3500);
  }

  async function copySource() {
    try {
      await navigator.clipboard.writeText(spec.raw);
      copiedSource = true;
      setTimeout(() => {
        copiedSource = false;
      }, 1600);
    } catch {
      // Clipboard unavailable
    }
  }

  function handleKeydown(event: KeyboardEvent) {
    if (expanded && event.key === 'Escape') {
      expanded = false;
    }
  }

  onMount(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.id !== instanceId) return;
      if (data.type === 'lo-visual:resize' && typeof data.height === 'number' && Number.isFinite(data.height)) {
        height = Math.max(160, Math.min(2200, Math.ceil(data.height) + 4));
      } else if (data.type === 'lo-visual:error' && typeof data.message === 'string') {
        runtimeError = data.message;
      } else if (data.type === 'lo-visual:snapshot') {
        exporting = false;
        if (typeof data.dataUrl === 'string' && data.dataUrl.startsWith('data:image/png')) {
          downloadDataUrl(data.dataUrl, 'png');
          showHint('已保存 PNG');
        } else if (typeof data.svgUrl === 'string' && data.svgUrl.startsWith('data:image/svg+xml')) {
          downloadDataUrl(data.svgUrl, 'svg');
          showHint('已保存 SVG');
        } else {
          showHint(typeof data.error === 'string' ? data.error : '导出失败');
        }
      }
    };
    window.addEventListener('message', onMessage);

    const syncTheme = () => {
      const next = detectTheme();
      if (next !== theme) {
        theme = next;
        postToFrame(frameEl, instanceId, { type: 'lo-visual:theme', theme: next });
        if (expanded) postToFrame(modalFrameEl, `${instanceId}_modal`, { type: 'lo-visual:theme', theme: next });
      }
    };
    const mo = new MutationObserver(syncTheme);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener?.('change', syncTheme);

    return () => {
      window.removeEventListener('message', onMessage);
      mo.disconnect();
      mq?.removeEventListener?.('change', syncTheme);
      if (statusTimer) clearTimeout(statusTimer);
    };
  });

  function onFrameLoad() {
    postToFrame(frameEl, instanceId, { type: 'lo-visual:theme', theme });
    postToFrame(frameEl, instanceId, { type: 'lo-visual:measure' });
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<figure class="lo-visual-card" class:is-compact={compact}>
  <div class="lo-visual-head">
    <div class="lo-visual-title-group">
      <span class="lo-visual-badge">{spec.interactive ? '交互图解' : '矢量图解'}</span>
      {#if spec.title}
        <span class="lo-visual-title">{spec.title}</span>
      {/if}
    </div>
    <div class="lo-visual-actions">
      {#if exportStatus}
        <span class="lo-visual-hint" role="status">{exportStatus}</span>
      {/if}
      {#if spec.hasSvg || spec.hasCanvas}
        <button type="button" class="lo-visual-btn" onclick={requestExport} disabled={exporting} title="导出高清 PNG 图片">
          {exporting ? '导出中…' : '存图'}
        </button>
      {/if}
      <button type="button" class="lo-visual-btn" onclick={() => { expanded = true; }} title="放大全屏查看">
        放大
      </button>
      <button type="button" class="lo-visual-btn" onclick={() => { showSource = !showSource; }} aria-expanded={showSource}>
        {showSource ? '收起源码' : '源码'}
      </button>
    </div>
  </div>

  <div class="lo-visual-stage">
    <iframe
      bind:this={frameEl}
      class="lo-visual-frame"
      title={spec.title || '交互知识图解'}
      sandbox="allow-scripts"
      referrerpolicy="no-referrer"
      {srcdoc}
      style={`height:${height}px;`}
      onload={onFrameLoad}
    ></iframe>
  </div>

  {#if runtimeError}
    <div class="lo-visual-error" role="alert">
      交互脚本运行异常：{runtimeError}
    </div>
  {/if}

  {#if spec.caption}
    <figcaption class="lo-visual-caption">{spec.caption}</figcaption>
  {/if}

  {#if showSource}
    <div class="lo-visual-source">
      <div class="lo-visual-source-bar">
        <span>lo-visual 源码</span>
        <button type="button" class="lo-visual-btn" onclick={copySource}>
          {copiedSource ? '已复制' : '复制源码'}
        </button>
      </div>
      <pre><code>{spec.raw}</code></pre>
    </div>
  {/if}
</figure>

{#if expanded}
  <div
    class="lo-visual-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label={spec.title || '交互知识图解放大视图'}
    tabindex="-1"
    onclick={(e) => { if (e.target === e.currentTarget) expanded = false; }}
    onkeydown={(e) => { if (e.key === 'Escape') expanded = false; }}
  >
    <div class="lo-visual-modal">
      <div class="lo-visual-head">
        <div class="lo-visual-title-group">
          <span class="lo-visual-badge">{spec.interactive ? '交互图解' : '矢量图解'}</span>
          <span class="lo-visual-title">{spec.title || '交互知识图解'}</span>
        </div>
        <div class="lo-visual-actions">
          <button type="button" class="lo-visual-btn" onclick={() => { expanded = false; }}>关闭 (Esc)</button>
        </div>
      </div>
      <iframe
        bind:this={modalFrameEl}
        class="lo-visual-modal-frame"
        title={spec.title || '交互知识图解放大视图'}
        sandbox="allow-scripts"
        referrerpolicy="no-referrer"
        srcdoc={modalSrcdoc}
      ></iframe>
    </div>
  </div>
{/if}

<style>
  .lo-visual-card {
    margin: 0.75rem 0;
    border: 1px solid var(--rule, #d5e0ec);
    border-radius: 12px;
    background: var(--surface-subtle, #ffffff);
    overflow: hidden;
    box-shadow: 0 2px 10px rgba(19, 57, 106, 0.04);
  }
  .lo-visual-card.is-compact {
    margin: 0.5rem 0;
    border-radius: 10px;
  }
  .lo-visual-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 12px;
    background: var(--card, #f8fafd);
    border-bottom: 1px solid var(--rule, #d5e0ec);
  }
  .lo-visual-title-group {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .lo-visual-badge {
    flex: none;
    font-size: 11px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--accent-wash, #eaf2ff);
    color: var(--accent, #2b7fff);
    letter-spacing: 0.02em;
  }
  .lo-visual-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--ink, #1b2230);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .lo-visual-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
  }
  .lo-visual-hint {
    font-size: 11.5px;
    color: var(--ink-3, #6a7a90);
  }
  .lo-visual-btn {
    border: 1px solid var(--rule, #d5e0ec);
    background: var(--surface-subtle, #ffffff);
    color: var(--ink-2, #46556b);
    font-size: 11.5px;
    font-weight: 500;
    padding: 3px 9px;
    border-radius: 7px;
    cursor: pointer;
    transition: border-color 140ms ease, color 140ms ease, background-color 140ms ease;
  }
  .lo-visual-btn:hover:not(:disabled) {
    border-color: var(--accent, #2b7fff);
    color: var(--ink, #1b2230);
  }
  .lo-visual-btn:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .lo-visual-stage {
    width: 100%;
    background: var(--surface-subtle, #ffffff);
  }
  .lo-visual-frame {
    display: block;
    width: 100%;
    border: 0;
    background: transparent;
    transition: height 140ms ease;
  }
  .lo-visual-caption {
    padding: 8px 14px 10px;
    font-size: 12.5px;
    color: var(--ink-2, #46556b);
    border-top: 1px solid var(--rule, #d5e0ec);
    background: var(--card, #f8fafd);
    line-height: 1.5;
  }
  .lo-visual-error {
    padding: 8px 12px;
    font-size: 12px;
    color: var(--danger, #b42318);
    background: color-mix(in srgb, var(--danger, #b42318) 8%, var(--surface-subtle, #ffffff));
    border-top: 1px solid var(--rule, #d5e0ec);
  }
  .lo-visual-source {
    border-top: 1px solid var(--rule, #d5e0ec);
    background: var(--card, #f8fafd);
  }
  .lo-visual-source-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 12px;
    font-size: 11.5px;
    color: var(--ink-3, #6a7a90);
    border-bottom: 1px solid var(--rule, #d5e0ec);
  }
  .lo-visual-source pre {
    margin: 0;
    padding: 10px 12px;
    max-height: 280px;
    overflow: auto;
    font-size: 12px;
    line-height: 1.45;
  }
  .lo-visual-backdrop {
    position: fixed;
    inset: 0;
    z-index: 9000;
    background: rgba(15, 23, 42, 0.52);
    backdrop-filter: blur(4px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }
  .lo-visual-modal {
    width: min(1040px, 94vw);
    height: min(760px, 88vh);
    background: var(--surface-subtle, #ffffff);
    border: 1px solid var(--rule, #d5e0ec);
    border-radius: 14px;
    box-shadow: 0 24px 64px rgba(15, 23, 42, 0.28);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .lo-visual-modal-frame {
    flex: 1;
    width: 100%;
    border: 0;
    background: transparent;
  }
</style>
