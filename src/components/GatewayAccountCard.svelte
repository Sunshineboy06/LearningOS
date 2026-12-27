<script lang="ts">
  import Icon from './Icon.svelte';
  import { onMount } from 'svelte';
  import {
    gatewayNames, getGatewayOrder, setGatewayOrder, listGatewayLogs,
    type GatewayProvider, type GatewayRequestLog
  } from '../lib';
  import GatewayProviderCard from './GatewayProviderCard.svelte';

  const cardMeta: Record<GatewayProvider, { loginLabel: string; growth: boolean; checkin: boolean }> = {
    workbuddy: { loginLabel: '登录 WorkBuddy', growth: true, checkin: true },
    'workbuddy-intl': { loginLabel: '登录 WorkBuddy 国际版', growth: false, checkin: false },
    trae: { loginLabel: '登录 Trae', growth: false, checkin: true },
    codearts: { loginLabel: '登录 CodeArts', growth: true, checkin: true }
  };

  let priority = $state<GatewayProvider[]>(getGatewayOrder());
  let logsOpen = $state(false);
  let logs = $state<GatewayRequestLog[]>([]);
  let logsError = $state('');
  let logsLoading = $state(false);
  let logTimer: ReturnType<typeof setInterval> | undefined;
  let alive = true;

  function move(index: number, delta: number) {
    const next = [...priority];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    priority = setGatewayOrder(next);
  }
  async function loadLogs() {
    if (!alive) return;
    logsLoading = true;
    try {
      logs = await listGatewayLogs();
      logsError = '';
    } catch (e) {
      logsError = e instanceof Error ? e.message : '加载请求日志失败';
    } finally {
      logsLoading = false;
    }
  }
  function toggleLogs() {
    logsOpen = !logsOpen;
    if (logsOpen) {
      void loadLogs();
      logTimer = setInterval(() => { void loadLogs(); }, 2000);
    } else if (logTimer) {
      clearInterval(logTimer);
      logTimer = undefined;
    }
  }
  onMount(() => () => {
    alive = false;
    if (logTimer) clearInterval(logTimer);
  });
  function formatTime(ms: number) {
    try { return new Date(ms).toLocaleTimeString('zh-CN', { hour12: false }); }
    catch { return String(ms); }
  }
  function formatDateTime(ms: number) {
    try { return new Date(ms).toLocaleString('zh-CN', { hour12: false }); }
    catch { return String(ms); }
  }
  function formatSpeed(value?: number | null) {
    return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(1) + ' tok/s' : '—';
  }
  function formatMessages(text: string) {
    if (!text) return '（无消息）';
    try {
      const parsed = JSON.parse(text) as { role?: string; content?: unknown }[];
      if (Array.isArray(parsed)) {
        return parsed.map((message) => {
          const role = message?.role || 'unknown';
          const content = message?.content;
          if (typeof content === 'string') return `[${role}]\n${content}`;
          return `[${role}]\n${JSON.stringify(content, null, 2)}`;
        }).join('\n\n');
      }
    } catch { /* keep raw text */ }
    return text;
  }
</script>

<div class="accounts">
  <div class="row">
    <h3>使用模型账号</h3>
  </div>
  <p>请使用自己的账号并遵守平台条款。第三方接入可能被平台限制。登录后默认优先使用账号额度，学习内容会发送给所选服务商。</p>
  {#each priority as id (id)}
    <div class="priority">
      <GatewayProviderCard
        id={id}
        name={gatewayNames[id]}
        loginLabel={cardMeta[id].loginLabel}
        growth={cardMeta[id].growth}
        checkin={cardMeta[id].checkin} />
    </div>
  {/each}

  <details><summary>平台排序与请求日志</summary>
  <p>服务商顺序可调整：多个模型账号同时可用时，默认使用排在最前面的服务商。</p>
  {#each priority as id, index (id)}
    <div class="priority">
      <div class="priority-head">
        <span>优先 {index + 1} · {gatewayNames[id]}</span>
        <button type="button" class="btn btn-sm" disabled={index === 0}
          aria-label={'上移 ' + gatewayNames[id]} onclick={() => move(index, -1)}>上移</button>
        <button type="button" class="btn btn-sm" disabled={index === priority.length - 1}
          aria-label={'下移 ' + gatewayNames[id]} onclick={() => move(index, 1)}>下移</button>
      </div>
    </div>
  {/each}
  <div class="logs-toggle">
    <button type="button" class="btn btn-sm" onclick={toggleLogs}><Icon name="note" size={16} />
      {logsOpen ? '收起请求日志' : '请求日志'}
    </button>
  </div>
  {#if logsOpen}
    <section class="logs" aria-label="请求日志">
      <div class="logs-head">
        <strong>最近请求日志</strong>
        <span>仅保留本次客户端启动后的最近 100 条对话请求</span>
        <button type="button" class="btn btn-sm" disabled={logsLoading} onclick={() => { void loadLogs(); }}>刷新</button>
      </div>
      {#if logsError}<p role="alert">{logsError}</p>{/if}
      {#if !logs.length && !logsLoading}<p>暂无请求记录</p>{/if}
      {#each logs as entry (entry.id)}
        <details class="log-item">
          <summary>
            <span class="tag">{gatewayNames[entry.provider] ?? entry.provider}</span>
            <span>{entry.model || '未指定模型'}</span>
            <span class:fail={!!entry.error} class:ok={!entry.error}>
              {entry.error ? '失败 ' + entry.status : entry.status}
            </span>
            <span>{formatTime(entry.startedAt)}</span>
            <span>{entry.durationMs} ms</span>
            {#if entry.firstTokenMs != null}<span>首字 {entry.firstTokenMs} ms</span>{/if}
            <span>{entry.completionTokens} / {entry.totalTokens} tok</span>
            <span>{formatSpeed(entry.tokensPerSecond)}</span>
            {#if entry.stream}<span>流式</span>{/if}
          </summary>
          <div class="log-body">
            {#if entry.error}<p class="error">错误：{entry.error}</p>{/if}
            <div class="meta">
              请求时间 {formatDateTime(entry.startedAt)} · 响应耗时 {entry.durationMs} ms ·
              首字 {entry.firstTokenMs != null ? entry.firstTokenMs + ' ms' : '—'} ·
              输入 {entry.promptTokens} tok · 输出 {entry.completionTokens} tok · 总计 {entry.totalTokens} tok ·
              流速 {formatSpeed(entry.tokensPerSecond)}
            </div>
            <h4>请求消息</h4>
            <pre>{formatMessages(entry.requestMessages)}</pre>
            {#if entry.reasoning}
              <h4>思考内容</h4>
              <pre>{entry.reasoning}</pre>
            {/if}
            <h4>响应内容</h4>
            <pre>{entry.response || '（无文本响应）'}</pre>
          </div>
        </details>
      {/each}
    </section>
  {/if}
  </details>
</div>

<style>
  .accounts { margin-top: 24px; padding-top: 18px; border-top: 1px solid var(--rule); display: grid; gap: 10px; }
  h3, p { margin: 0; }
  h3 { font-size: 16px; }
  .row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .row > :last-child { margin-left: auto; }
  p { color: var(--ink-2); font-size: 13px; line-height: 1.65; overflow-wrap: anywhere; }
  .priority { display: grid; gap: 4px; }
  .priority-head { display: flex; align-items: center; gap: 6px; }
  .priority-head span { color: var(--ink-2); font-size: 12px; }
  .logs-toggle { display: flex; justify-content: flex-start; }
  .logs { border: 1px solid var(--rule); border-radius: 12px; padding: 12px 14px; display: grid; gap: 8px; }
  .logs-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .logs-head span { color: var(--ink-2); font-size: 12px; }
  .logs-head button { margin-left: auto; }
  .log-item { border: 1px solid var(--rule); border-radius: 8px; overflow: hidden; }
  summary { cursor: pointer; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; padding: 8px 10px; color: var(--ink-2); font-size: 12px; }
  .tag { color: var(--ink); font-weight: 600; }
  .ok { color: var(--green-700); }
  .fail { color: var(--danger, #b42318); font-weight: 600; }
  .log-body { border-top: 1px solid var(--rule); padding: 8px 10px 10px; display: grid; gap: 6px; }
  .meta { color: var(--ink-2); font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
  .log-body h4 { margin: 4px 0 0; font-size: 12px; }
  .log-body .error { color: var(--danger, #b42318); }
  pre { margin: 0; padding: 8px 10px; background: var(--paper); border: 1px solid var(--rule); border-radius: 6px; font-size: 12px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 240px; overflow: auto; }
</style>
