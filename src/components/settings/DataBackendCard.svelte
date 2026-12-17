<script lang="ts">
  import Icon from '../Icon.svelte';
  import {
    getDataBackendStatus,
    LOCAL_SERVICE_PORT,
    migrateToLocalService,
    onDataBackendChanged,
    setDataBackend,
    type DataBackendStatus,
    type MigrationProgress,
    type MigrationReport
  } from '../../lib';

  const PHASE: Record<MigrationProgress['phase'], string> = { export: '读取本地数据', upload: '写入数据目录', verify: '逐表核对', done: '完成' };

  let status = $state<DataBackendStatus | null>(null);
  let progress = $state<MigrationProgress | null>(null);
  let report = $state<MigrationReport | null>(null);
  let busy = $state(false);
  let error = $state('');
  let abort: AbortController | null = null;

  async function refresh() {
    try {
      status = await getDataBackendStatus();
    } catch (e) {
      error = e instanceof Error ? e.message : '读取状态失败';
    }
  }

  $effect(() => {
    void refresh();
    return onDataBackendChanged(() => void refresh());
  });

  async function migrate() {
    busy = true;
    error = '';
    report = null;
    const controller = new AbortController();
    abort = controller;
    try {
      report = await migrateToLocalService({ signal: controller.signal, onProgress: (p) => (progress = p) });
      if (!report.ok) error = report.error ?? '迁移没有完成，原来的数据没有动。';
      await refresh();
    } catch (e) {
      if (!controller.signal.aborted) error = e instanceof Error ? e.message : '迁移失败';
    } finally {
      busy = false;
      abort = null;
      progress = null;
    }
  }

  async function switchTo(kind: DataBackendStatus['kind']) {
    error = '';
    try {
      status = await setDataBackend(kind);
    } catch (e) {
      error = e instanceof Error ? e.message : '切换失败';
    }
  }

  function size(bytes: number): string {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  }

  let mismatched = $derived(report ? Object.entries(report.tables).filter(([, v]) => v.source !== v.target) : []);
</script>

<section class="tile-card settings-card" aria-labelledby="backend-heading">
  <div class="section-head">
    <h2 id="backend-heading" class="section-title">数据存储位置</h2>
    <p class="section-desc">
      默认存在浏览器里。启动本地数据服务后，可以把全部资料搬进电脑上的 LearningOS-Data 文件夹：数据库、原始文件和 Markdown 知识库都在里面，能直接备份、同步，也不怕清浏览器缓存。
    </p>
  </div>

  {#if status}
    <dl class="facts">
      <div><dt>当前使用</dt><dd>{status.kind === 'local-service' ? '本地数据服务' : '浏览器存储（IndexedDB）'}</dd></div>
      <div>
        <dt>本地数据服务</dt>
        <dd>
          {#if status.serviceAvailable}
            <span class="dot is-on"></span>已运行{status.serviceVersion ? ` · v${status.serviceVersion}` : ''}
          {:else}
            <span class="dot"></span>未检测到（端口 {LOCAL_SERVICE_PORT}）
          {/if}
        </dd>
      </div>
      {#if status.dataDir}<div><dt>数据目录</dt><dd class="mono">{status.dataDir}</dd></div>{/if}
      {#if status.migratedAt}<div><dt>上次迁移</dt><dd>{new Date(status.migratedAt).toLocaleString('zh-CN')}</dd></div>{/if}
    </dl>

    {#if !status.serviceAvailable}
      <p class="section-desc">
        本地数据服务还没在运行。目前安装版还不会自动启动它；在项目目录先运行 <code>npm run build</code>，再运行
        <code>npm run serve:data -- --app dist</code>，然后打开它显示的地址。迁移要在保存旧数据的原地址上做。
      </p>
    {:else}
      <div class="v-actions">
        <button type="button" class="btn btn-primary btn-sm" disabled={busy} onclick={migrate}><Icon name="sync" size={16} />
          {busy ? '迁移中…' : status.migratedAt ? '重新迁移一次' : '把浏览器里的数据迁过去'}
        </button>
        {#if busy}<button type="button" class="btn btn-sm" onclick={() => abort?.abort()}>停止</button>{/if}
        {#if status.kind === 'indexeddb' && status.migratedAt}
          <button type="button" class="btn btn-sm" disabled={busy} onclick={() => switchTo('local-service')}><Icon name="sync" size={16} />改用本地数据服务</button>
        {:else if status.kind === 'local-service'}
          <button type="button" class="btn btn-sm btn-ghost" disabled={busy} onclick={() => switchTo('indexeddb')}><Icon name="sync" size={16} />改回浏览器存储</button>
        {/if}
      </div>
      <p class="section-desc">迁移只复制，不删除浏览器里的原数据；核对一致之后才建议切换。</p>
    {/if}
  {/if}

  {#if progress}
    <div class="progress" role="status">
      <span>{PHASE[progress.phase]}{progress.table ? ` · ${progress.table}` : ''}</span>
      <progress max={Math.max(1, progress.total)} value={progress.done}></progress>
    </div>
  {/if}
  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}
  {#if report?.ok}
    <p class="section-desc ok" role="status">
      迁移完成：{Object.keys(report.tables).length} 张表，{report.objects.files > 0
        ? `${report.objects.files} 个原件（去重 ${report.objects.deduplicated} 个，共 ${size(report.objects.bytes)}）`
        : '没有需要搬的原件'}。
      {#if mismatched.length === 0}逐表核对一致。{/if}
    </p>
  {/if}
  {#if mismatched.length > 0}
    <ul class="mismatch">
      {#each mismatched as [table, v] (table)}<li>{table}：浏览器 {v.source} 条，数据目录 {v.target} 条</li>{/each}
    </ul>
  {/if}
</section>

<style>
  .facts { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; margin: 0 0 12px; }
  .facts div { display: flex; gap: 12px; font-size: 13.5px; }
  .facts dt { flex: none; width: 96px; color: var(--ink-3); }
  .facts dd { margin: 0; color: var(--ink); display: flex; align-items: center; gap: 6px; min-width: 0; }
  .mono { font-family: var(--mono, ui-monospace, monospace); font-size: 12.5px; overflow-wrap: anywhere; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--rule); }
  .dot.is-on { background: var(--success, #2ba882); }
  .progress { display: flex; align-items: center; gap: 10px; font-size: 13px; color: var(--ink-2); margin-top: 10px; }
  .progress progress { flex: 1; max-width: 320px; }
  .ok { color: var(--success, #1d6b48); }
  .mismatch { margin: 6px 0 0; padding-left: 18px; font-size: 13px; color: var(--danger, #b42318); }
  code { font-family: var(--mono, ui-monospace, monospace); font-size: 12.5px; padding: 1px 5px; border-radius: 4px; background: var(--paper-2); border: 1px solid var(--rule); }
</style>
