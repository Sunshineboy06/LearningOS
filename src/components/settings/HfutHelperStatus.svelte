<script lang="ts">
  import {
    getHfutHelperState,
    onHfutHelperState,
    syncHfutAi4sHelper,
    type HfutHelperSyncState
  } from '../../lib';
  import Icon from '../Icon.svelte';

  let { compact = false, showOfflineHint = false }: { compact?: boolean; showOfflineHint?: boolean } = $props();
  let helper = $state<HfutHelperSyncState>(getHfutHelperState());
  let resyncing = $state(false);
  let message = $state('');

  $effect(() => onHfutHelperState((next) => {
    helper = next;
  }));

  let syncedOk = $derived(
    helper.online &&
    helper.ready &&
    (helper.sessionState === '' || helper.sessionState === 'connected') &&
    helper.hasApiKey &&
    helper.synced
  );
  let endpointLabel = $derived(helper.port ? `127.0.0.1:${helper.port}` : helper.baseUrl);

  async function resync() {
    if (resyncing) return;
    resyncing = true;
    message = '';
    try {
      const result = await syncHfutAi4sHelper({ force: true });
      if (!result.state.online) {
        message = '未检测到「合肥工业大学AI4S使用助手」，请确认已启动助手后重试。';
      } else if (result.state.synced) {
        message = result.changed ? '已重新同步助手配置' : '助手配置已是最新';
      } else if (result.state.lastError) {
        message = result.state.lastError;
      }
    } catch {
      message = '重新同步失败，请稍后重试';
    } finally {
      resyncing = false;
    }
  }
</script>

{#if helper.online}
  <div
    class="helper-status"
    class:is-ready={syncedOk}
    class:is-pending={!syncedOk}
    class:compact
    role="status"
  >
    <div class="helper-head">
      <span class="helper-dot" aria-hidden="true"></span>
      <strong>{syncedOk ? '已自动同步校外助手' : '已检测到「合肥工业大学AI4S使用助手」'}</strong>
      {#if helper.helperVersion}<span class="helper-version">v{helper.helperVersion}</span>{/if}
    </div>
    {#if syncedOk}
      <p class="helper-copy">
        当前端口 <code>{endpointLabel}</code> · 模型 <code>{helper.model}</code>{#if helper.models.length > 1}（共 {helper.models.length} 个可用模型）{/if}
      </p>
    {:else}
      <p class="helper-copy">
        {#if helper.sessionState && helper.sessionState !== 'connected'}
          请在「合肥工业大学AI4S使用助手」中完成 WebVPN 登录
        {:else if !helper.hasApiKey}
          请在「合肥工业大学AI4S使用助手」中验证 API 密钥
        {:else}
          请在「合肥工业大学AI4S使用助手」中检查 WebVPN 登录与密钥
        {/if}，完成后点「立即重新同步」。
      </p>
      {#if helper.lastError}<p class="helper-warn">{helper.lastError}</p>{/if}
    {/if}
    <div class="helper-actions">
      <button
        type="button"
        class="btn btn-sm"
        disabled={resyncing || helper.checking}
        onclick={() => void resync()}
      >
        <Icon name="sync" size={14} />{resyncing || helper.checking ? '同步中…' : '立即重新同步'}
      </button>
      {#if message}<span class="helper-msg">{message}</span>{/if}
    </div>
  </div>
{:else if showOfflineHint}
  <div class="helper-status compact is-offline" role="status">
    <div class="helper-head">
      <span class="helper-dot" aria-hidden="true"></span>
      <strong>校外使用请先启动「合肥工业大学AI4S使用助手」</strong>
    </div>
    <p class="helper-copy">
      尚未检测到本机助手。校友在校外使用时，请先启动助手并完成 WebVPN 登录和密钥验证，Learning OS 会自动同步端口与密钥；校内网络仍可直接使用上方校园网地址。
    </p>
    <div class="helper-actions">
      <button
        type="button"
        class="btn btn-sm"
        disabled={resyncing || helper.checking}
        onclick={() => void resync()}
      >
        <Icon name="sync" size={14} />{resyncing || helper.checking ? '检测中…' : '重新检测助手'}
      </button>
      {#if message}<span class="helper-msg">{message}</span>{/if}
    </div>
  </div>
{/if}

<style>
  .helper-status {
    display: grid;
    gap: 6px;
    padding: 10px 12px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 12.5px;
    line-height: 1.55;
  }
  .helper-status.is-ready {
    border-color: color-mix(in srgb, var(--green-700) 30%, var(--rule));
    background: var(--green-wash, #e9f5ef);
  }
  .helper-status.compact {
    padding: 8px 10px;
    border-radius: 10px;
    font-size: 12px;
  }
  .helper-head {
    display: flex;
    align-items: center;
    gap: 7px;
    color: var(--ink);
    flex-wrap: wrap;
  }
  .helper-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--green-700, #157a5b);
    flex: none;
  }
  .is-pending .helper-dot {
    background: #c58a1f;
  }
  .is-offline .helper-dot {
    background: var(--ink-3, #8a94a6);
  }
  .helper-version {
    font-size: 11px;
    color: var(--ink-3);
  }
  .helper-copy {
    margin: 0;
  }
  .helper-copy code {
    font-size: 11.5px;
    color: var(--ink);
  }
  .helper-warn {
    margin: 0;
    font-size: 12px;
    color: var(--ink-3);
  }
  .helper-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .helper-msg {
    font-size: 12px;
    color: var(--ink-3);
  }
</style>
