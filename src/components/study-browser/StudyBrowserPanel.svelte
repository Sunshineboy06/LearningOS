<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import {
    openBookBrowser,
    openReadingBrowser,
    studyBrowser,
    type StudyBrowserPage,
    type StudyBrowserProposal,
    type StudyBrowserReceipt,
    type StudyBrowserSelection
  } from '../../lib';
  import Icon from '../Icon.svelte';

  interface Props {
    /** Host-generated task identity; the core remembers the approved page under this id. */
    taskId: string;
    spaceId: string;
    spaceName?: string;
    /** Optional other courses in an exam plan, so imports can be sent to a chosen course. */
    spaceOptions?: Array<{ id: string; name: string }>;
    planId?: string;
    planName?: string;
    /** Prefill the address field when embedded from reading home. */
    initialUrl?: string;
    onOpenArticle?: (articleId: string) => void;
    /** Hand a locally previewed excerpt to the companion as the selected context. */
    onUseSelection?: (selection: { text: string; source: string; title: string }) => void;
    onClose?: () => void;
  }

  let {
    taskId,
    spaceId,
    spaceName = '当前课程',
    spaceOptions,
    planId,
    planName,
    initialUrl = '',
    onOpenArticle,
    onUseSelection,
    onClose
  }: Props = $props();

  let capability = $state<{ available: boolean; message: string } | null>(null);
  let checking = $state(true);
  let page = $state<StudyBrowserPage | null>(null);
  let busy = $state(false);
  let stopped = $state(false);
  let urlInput = $state(untrack(() => initialUrl));
  let scopeError = $state('');
  let actionError = $state('');
  let notice = $state('');

  let findQuery = $state('');
  let findHits = $state<string[]>([]);
  let findIndex = $state(0);
  let findNote = $state('');

  let selectedHandle = $state('');
  let selection = $state<StudyBrowserSelection | null>(null);

  let proposal = $state<StudyBrowserProposal | null>(null);
  let proposalLink = $state('');
  let receipt = $state<StudyBrowserReceipt | null>(null);
  let targetSpaceId = $state('');

  let activeTaskId = $state(untrack(() => taskId));
  let abortCtrl: AbortController | null = null;

  let targets = $derived.by(() => {
    if (spaceOptions && spaceOptions.length > 0) return spaceOptions;
    return spaceId ? [{ id: spaceId, name: spaceName }] : [];
  });
  let targetName = $derived(targets.find((t) => t.id === targetSpaceId)?.name ?? spaceName);
  let targetLabel = $derived(
    planId ? `「${planName ?? '本次备考'}」${targetName ? ` · ${targetName}` : ''}` : `「${targetName}」`
  );
  // A pending proposal keeps the course chosen when the file was opened; never display a different target.
  let proposalTargetLabel = $derived.by(() => {
    const pending = proposal;
    if (!pending) return targetLabel;
    const name = targets.find((t) => t.id === pending.spaceId)?.name ?? pending.spaceId;
    return pending.planId
      ? `「${planName ?? '本次备考'}」${name ? ` · ${name}` : ''}`
      : `「${name}」`;
  });

  $effect(() => {
    const ids = targets.map((t) => t.id);
    if (!targetSpaceId || !ids.includes(targetSpaceId)) {
      targetSpaceId = spaceId && ids.includes(spaceId) ? spaceId : (ids[0] ?? '');
    }
    if (proposal && !ids.includes(proposal.spaceId)) {
      const handle = proposal.handle;
      proposal = null;
      proposalLink = '';
      receipt = null;
      try {
        studyBrowser.reject(handle);
      } catch {
        /* handle already expired */
      }
    }
  });

  function messageOf(err: unknown): string {
    if (err && typeof err === 'object' && 'message' in err) {
      const m = (err as { message?: unknown }).message;
      if (typeof m === 'string' && m.trim()) return m;
    }
    return '这一步没有完成，请稍后重试。';
  }

  function resetTransient() {
    findQuery = '';
    findHits = [];
    findIndex = 0;
    findNote = '';
    selectedHandle = '';
    selection = null;
    proposal = null;
    proposalLink = '';
    receipt = null;
    actionError = '';
    notice = '';
  }

  function refreshCurrent() {
    const current = studyBrowser.current(activeTaskId);
    const pageChanged = Boolean(page && current && page.pageId !== current.pageId);
    page = current;
    if (!current && !stopped) {
      stopped = true;
      const keepError = actionError;
      resetTransient();
      actionError = keepError;
    } else if (pageChanged) {
      // Model-driven or external navigation invalidates the old page's selection and pending download.
      resetTransient();
    }
  }

  onMount(() => {
    let disposed = false;
    const unsub = studyBrowser.subscribe(() => {
      if (disposed) return;
      refreshCurrent();
    });
    void (async () => {
      try {
        const cap = await studyBrowser.capability();
        if (!disposed) capability = cap;
      } catch (err) {
        if (!disposed) capability = { available: false, message: messageOf(err) };
      } finally {
        if (!disposed) checking = false;
      }
    })();
    return () => {
      disposed = true;
      unsub();
      abortCtrl?.abort();
      abortCtrl = null;
      studyBrowser.stop();
    };
  });

  $effect(() => {
    const next = taskId;
    if (next === activeTaskId) return;
    abortCtrl?.abort();
    abortCtrl = null;
    studyBrowser.stop();
    activeTaskId = next;
    page = null;
    stopped = false;
    busy = false;
    scopeError = '';
    resetTransient();
  });

  function validateScope(raw: string): { ok: true; url: string; domain: string } | { ok: false; message: string } {
    const value = raw.trim();
    if (!value) return { ok: false, message: '先粘贴一个公开的 HTTPS 网页地址。' };
    let parsed: URL;
    try {
      parsed = new URL(value);
    } catch {
      return { ok: false, message: '这个地址格式不正确，请粘贴完整的 https:// 链接。' };
    }
    if (parsed.protocol !== 'https:') {
      return { ok: false, message: '只支持公开的 https:// 网页，不能打开 http、本地文件或其他协议。' };
    }
    if (parsed.username || parsed.password) {
      return { ok: false, message: '地址里不能带用户名或密码，请去掉后重试。' };
    }
    if (parsed.search) {
      return { ok: false, message: '请去掉地址中 ? 后面的查询参数，只保留公开页面地址。' };
    }
    if (!parsed.hostname) return { ok: false, message: '这个地址缺少站点域名。' };
    return { ok: true, url: parsed.toString(), domain: parsed.hostname };
  }

  let scopePreview = $derived.by(() => {
    const v = validateScope(urlInput);
    return v.ok ? v : null;
  });

  async function startBrowsing(raw: string = urlInput) {
    if (busy) return;
    const v = validateScope(raw);
    if (!v.ok) {
      scopeError = v.message;
      return;
    }
    scopeError = '';
    actionError = '';
    notice = '';
    busy = true;
    stopped = false;
    resetTransient();
    const ctrl = new AbortController();
    abortCtrl = ctrl;
    try {
      const next = await studyBrowser.start(v.url, activeTaskId, ctrl.signal);
      if (abortCtrl === ctrl) page = next;
    } catch (err) {
      if (abortCtrl === ctrl) {
        actionError = messageOf(err);
        if (studyBrowser.current(activeTaskId)) page = studyBrowser.current(activeTaskId);
      }
    } finally {
      if (abortCtrl === ctrl) {
        abortCtrl = null;
        busy = false;
      }
    }
  }

  function normalizeBrowserUrl(raw: string): string {
    const value = raw.trim();
    if (!value) return '';
    return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value) ? value : `https://${value}`;
  }

  async function openStandalone(raw: string = urlInput) {
    if (busy) return;
    const target = normalizeBrowserUrl(raw);
    if (!target) {
      scopeError = '请输入要打开的网页或视频链接。';
      return;
    }
    scopeError = '';
    actionError = '';
    notice = '';
    try {
      await openReadingBrowser(target, '');
      notice = '已在独立学习浏览器窗口中打开。';
    } catch (err) {
      actionError = err instanceof Error && err.message ? err.message : '无法打开学习浏览器，请检查链接后重试。';
    }
  }

  async function openBookSearch() {
    if (busy) return;
    actionError = '';
    notice = '';
    try {
      await openBookBrowser('');
      notice = '已打开找书窗口。';
    } catch (err) {
      actionError = err instanceof Error && err.message ? err.message : '无法打开找书窗口，请检查桌面版本。';
    }
  }

  function stopBrowsing() {
    abortCtrl?.abort();
    abortCtrl = null;
    studyBrowser.stop();
    page = null;
    stopped = true;
    busy = false;
    resetTransient();
    notice = '已停止浏览，没有保留任何网页授权。';
  }

  async function navigate(kind: 'back' | 'forward' | 'open', handle?: string) {
    if (!page || busy) return;
    actionError = '';
    notice = '';
    busy = true;
    const ctrl = new AbortController();
    abortCtrl = ctrl;
    try {
      const next = await studyBrowser.navigate(
        page.pageId,
        kind === 'open' ? { kind: 'open', handle: handle ?? '' } : { kind },
        ctrl.signal
      );
      if (abortCtrl === ctrl) {
        page = next;
        resetTransient();
      }
    } catch (err) {
      if (abortCtrl === ctrl) {
        actionError = messageOf(err);
        refreshCurrent();
      }
    } finally {
      if (abortCtrl === ctrl) {
        abortCtrl = null;
        busy = false;
      }
    }
  }

  function runFind(next = false) {
    if (!page) return;
    const query = findQuery.trim();
    if (!query) {
      findHits = [];
      findNote = '';
      return;
    }
    try {
      if (!next) {
        findHits = studyBrowser.find(page.pageId, query);
        findIndex = 0;
      } else if (findHits.length > 0) {
        findIndex = (findIndex + 1) % findHits.length;
      }
      findNote = findHits.length > 0 ? `找到 ${findHits.length} 段，第 ${findIndex + 1} 段` : '页面里没有找到这个内容';
      if (findHits.length > 0) selectedHandle = findHits[findIndex] ?? '';
    } catch (err) {
      actionError = messageOf(err);
      findHits = [];
      findNote = '';
    }
  }

  function pickParagraph(handle: string) {
    if (!page) return;
    actionError = '';
    notice = '';
    try {
      selection = studyBrowser.select(page.pageId, handle);
      selectedHandle = handle;
    } catch (err) {
      actionError = messageOf(err);
      refreshCurrent();
    }
  }

  function useSelection() {
    if (!selection || !page) return;
    if (onUseSelection) {
      onUseSelection({ text: selection.text, source: selection.source, title: page.title });
      notice = '已把这段摘录带入伴学上下文，可以接着提问了。';
    } else {
      void copySelection();
    }
  }

  async function copySelection() {
    if (!selection) return;
    try {
      await navigator.clipboard?.writeText(selection.text);
      notice = '已复制摘录。';
    } catch {
      notice = '可以手动选中上面的摘录文字复制。';
    }
  }

  function clearSelection() {
    selection = null;
    selectedHandle = '';
  }

  async function askDownload(linkHandle: string) {
    if (!page || busy) return;
    actionError = '';
    notice = '';
    receipt = null;
    busy = true;
    const ctrl = new AbortController();
    abortCtrl = ctrl;
    try {
      const next = await studyBrowser.propose(
        page.pageId,
        linkHandle,
        { spaceId: targetSpaceId, ...(planId ? { planId } : {}) },
        ctrl.signal
      );
      if (abortCtrl === ctrl) {
        proposal = next;
        proposalLink = linkHandle;
      }
    } catch (err) {
      if (abortCtrl === ctrl) {
        actionError = messageOf(err);
        proposal = null;
        refreshCurrent();
      }
    } finally {
      if (abortCtrl === ctrl) {
        abortCtrl = null;
        busy = false;
      }
    }
  }

  function rejectProposal() {
    const current = proposal;
    proposal = null;
    proposalLink = '';
    receipt = null;
    if (current) {
      try {
        studyBrowser.reject(current.handle);
      } catch (err) {
        actionError = messageOf(err);
      }
    }
    notice = '已取消，没有下载或导入任何文件。';
  }

  /** Changing the course of an un-downloaded proposal must rebuild it under the new target. */
  async function changeTarget(nextId: string) {
    if (!nextId || nextId === targetSpaceId) return;
    targetSpaceId = nextId;
    const current = proposal;
    if (!current || receipt || busy || !page) return;
    const linkHandle = proposalLink;
    proposal = null;
    proposalLink = '';
    try {
      studyBrowser.reject(current.handle);
    } catch {
      /* old handle already expired */
    }
    if (!linkHandle) return;
    actionError = '';
    notice = '';
    busy = true;
    const ctrl = new AbortController();
    abortCtrl = ctrl;
    try {
      const next = await studyBrowser.propose(
        page.pageId,
        linkHandle,
        { spaceId: nextId, ...(planId ? { planId } : {}) },
        ctrl.signal
      );
      if (abortCtrl === ctrl) {
        proposal = next;
        proposalLink = linkHandle;
      }
    } catch (err) {
      if (abortCtrl === ctrl) {
        actionError = messageOf(err);
        proposal = null;
        receipt = null;
        refreshCurrent();
      }
    } finally {
      if (abortCtrl === ctrl) {
        abortCtrl = null;
        busy = false;
      }
    }
  }

  async function confirmDownload() {
    const current = proposal;
    if (!current || busy) return;
    actionError = '';
    busy = true;
    const ctrl = new AbortController();
    abortCtrl = ctrl;
    try {
      const next = await studyBrowser.download(current.handle, ctrl.signal);
      if (abortCtrl === ctrl) receipt = next;
    } catch (err) {
      if (abortCtrl === ctrl) {
        actionError = messageOf(err);
        refreshCurrent();
      }
    } finally {
      if (abortCtrl === ctrl) {
        abortCtrl = null;
        busy = false;
      }
    }
  }

  async function confirmImport() {
    const current = proposal;
    if (!current || busy) return;
    actionError = '';
    busy = true;
    const ctrl = new AbortController();
    abortCtrl = ctrl;
    try {
      const next = await studyBrowser.importDownloaded(current.handle, ctrl.signal);
      if (abortCtrl === ctrl) receipt = next;
    } catch (err) {
      if (abortCtrl === ctrl) {
        actionError = messageOf(err);
        refreshCurrent();
      }
    } finally {
      if (abortCtrl === ctrl) {
        abortCtrl = null;
        busy = false;
      }
    }
  }

  function closeReceipt() {
    proposal = null;
    proposalLink = '';
    receipt = null;
  }

  function formatSize(size: number | null): string {
    if (size === null || !Number.isFinite(size)) return '大小未知';
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
    return `${(size / 1024 / 1024).toFixed(1)} MB`;
  }

  function textParts(text: string, query: string): Array<{ text: string; hit: boolean }> {
    const q = query.trim();
    if (!q) return [{ text, hit: false }];
    const lower = text.toLowerCase();
    const needle = q.toLowerCase();
    const out: Array<{ text: string; hit: boolean }> = [];
    let start = 0;
    for (;;) {
      const at = lower.indexOf(needle, start);
      if (at < 0) break;
      if (at > start) out.push({ text: text.slice(start, at), hit: false });
      out.push({ text: text.slice(at, at + q.length), hit: true });
      start = at + q.length;
    }
    if (start < text.length) out.push({ text: text.slice(start), hit: false });
    return out.length ? out : [{ text, hit: false }];
  }

  function displaySource(source: string): string {
    try {
      const u = new URL(source);
      return `${u.host}${u.pathname}`;
    } catch {
      return source;
    }
  }
</script>

<section class="study-browser" aria-label="学习浏览器">
  <header class="sb-head">
    <div class="sb-title">
      <strong><Icon name="compass" size={15} />学习浏览器</strong>
      {#if page}
        <span class="sb-domain" title={page.source}>{page.domain}</span>
        <span class="sb-scope">只读 · 仅同站公开页面 · 不加载脚本和图片</span>
      {:else}
        <span class="sb-scope">受控浏览 · 仅你确认的公开页面</span>
      {/if}
    </div>
    <div class="sb-actions">
      {#if page}
        <button type="button" class="btn btn-sm btn-ghost" disabled={busy || !page.canBack} onclick={() => void navigate('back')} title="返回上一页">
          <Icon name="back" size={14} />后退
        </button>
        <button type="button" class="btn btn-sm btn-ghost" disabled={busy || !page.canForward} onclick={() => void navigate('forward')} title="前进到下一页">
          前进<Icon name="external" size={13} />
        </button>
        <button type="button" class="btn btn-sm btn-ghost" disabled={busy} onclick={() => void openStandalone(page?.source ?? '')} title="用完整的独立学习浏览器窗口打开当前页面">
          <Icon name="external" size={13} />独立窗口
        </button>
      {/if}
      {#if page || busy}
        <button type="button" class="btn btn-sm" onclick={stopBrowsing}><Icon name="stop" size={12} />停止浏览</button>
      {/if}
      {#if onClose}
        <button type="button" class="icon-btn" aria-label="收起学习浏览器" onclick={onClose}><Icon name="close" size={14} /></button>
      {/if}
    </div>
  </header>

  {#if checking}
    <p class="v-hint" role="status">正在检查网页读取能力…</p>
  {:else if capability && !capability.available}
    <div class="sb-fallback" role="note">
      <strong>当前环境不能直接读取网页</strong>
      <p>{capability.message || '此版本无法读取网页，请手动下载 PDF 或文本后从本地导入。'}</p>
      <p class="v-hint">可以继续使用页面上的「上传新资料」「导入资料」或原有的「去 Z-Library 找书」：手动下载有权使用的 PDF / 文本后，再从本地导入到课程或备考。这里不会模拟桌面读取能力。</p>
    </div>
  {:else}
    {#if actionError}<p class="alert alert-error sb-alert" role="alert">{actionError}</p>{/if}
    {#if notice}<p class="sb-notice" role="status">{notice}</p>{/if}

    {#if !page}
      <form class="sb-start" onsubmit={(e) => { e.preventDefault(); void startBrowsing(); }}>
        <label class="sb-label" for="study-browser-url">公开网页或视频链接</label>
        <div class="sb-url-row">
          <input
            id="study-browser-url"
            class="v-input"
            type="url"
            inputmode="url"
            placeholder="https://example.org/notes"
            bind:value={urlInput}
            disabled={busy}
            autocomplete="off"
          />
          <button type="submit" class="btn btn-sm btn-primary" disabled={busy}>
            {busy ? '正在打开…' : '允许并打开'}
          </button>
          <button type="button" class="btn btn-sm" disabled={busy} onclick={() => void openStandalone()}>
            独立窗口打开
          </button>
        </div>
        {#if scopeError}<p class="alert alert-error sb-alert" role="alert">{scopeError}</p>{/if}
        {#if scopePreview}
          <p class="sb-scope-line" role="status">
            将只访问 <strong>{scopePreview.domain}</strong> 的同站公开 HTTPS 页面（{displaySource(scopePreview.url)}）。
          </p>
        {/if}
        <div class="sb-quick-links" aria-label="常用站点" data-tour="browser-actions">
          <button type="button" class="btn btn-sm btn-ghost" disabled={busy} onclick={() => void startBrowsing('https://www.bilibili.com/')}>B 站</button>
          <button type="button" class="btn btn-sm btn-ghost" disabled={busy} onclick={() => void startBrowsing('https://www.icourse163.org/')}>中国大学 MOOC</button>
          <button type="button" class="btn btn-sm btn-ghost" disabled={busy} onclick={() => void openBookSearch()}>Z-Library 找书</button>
        </div>
        <p class="v-hint">
          页内只读仅在你主动确认后启用：不加载页面脚本、图片或弹窗，不共享登录态，页面文字只作为资料。
          需要登录或视频页面时，可点「独立窗口打开」使用完整学习浏览器（登录状态保留在本机）。
        </p>
      </form>
    {:else}
      <div class="sb-page-head">
        <div class="sb-page-title">
          <strong>{page.title || '未命名页面'}</strong>
          <span class="v-hint" title={displaySource(page.source)}>{displaySource(page.source)}</span>
        </div>
        <div class="sb-find">
          <input
            class="v-input"
            aria-label="在当前网页内查找"
            placeholder="在当前页查找…"
            bind:value={findQuery}
            onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); runFind(false); } }}
          />
          <button type="button" class="btn btn-sm" onclick={() => runFind(false)}><Icon name="search" size={13} />查找</button>
          {#if findHits.length > 1}
            <button type="button" class="btn btn-sm btn-ghost" onclick={() => runFind(true)}>下一处</button>
          {/if}
        </div>
      </div>
      {#if findNote}<p class="v-hint sb-find-note" role="status">{findNote}</p>{/if}

      <div class="sb-body">
        <div class="sb-text" aria-label="网页正文">
          {#if page.paragraphs.length === 0}
            <p class="v-hint">这个页面没有可阅读的正文段落。</p>
          {:else}
            {#each page.paragraphs as para (para.handle)}
              <div class:is-selected={selectedHandle === para.handle} class:is-hit={findHits.includes(para.handle)} class="sb-para">
                <p>
                  {#each textParts(para.text, findQuery) as part, i (i)}{#if part.hit}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}
                </p>
                <button type="button" class="btn btn-sm btn-ghost sb-pick" aria-label={`选为摘录：第 ${page.paragraphs.indexOf(para) + 1} 段`} onclick={() => pickParagraph(para.handle)}>
                  选为摘录
                </button>
              </div>
            {/each}
          {/if}
        </div>

        <aside class="sb-side">
          {#if selection}
            <section class="sb-sel" aria-label="摘录预览">
              <div class="sb-block-head">
                <strong>摘录预览</strong>
                <button type="button" class="icon-btn tiny" aria-label="取消摘录" onclick={clearSelection}><Icon name="close" size={11} /></button>
              </div>
              <p class="sb-sel-text">{selection.text}</p>
              <p class="v-hint">出处：{page.title || page.domain} · {displaySource(selection.source)}</p>
              <div class="sb-row">
                {#if onUseSelection}
                  <button type="button" class="btn btn-sm btn-primary" onclick={useSelection}>向伴学引用此段</button>
                {/if}
                <button type="button" class="btn btn-sm" onclick={() => void copySelection()}><Icon name="copy" size={12} />复制摘录</button>
              </div>
              <p class="v-hint">摘录只在本地预览；是否外发给模型、写入笔记由你和伴学里的确认步骤决定。</p>
            </section>
          {/if}

          {#if proposal}
            <section class="sb-proposal" aria-label="下载确认">
              <strong>{receipt ? '下载与导入' : '确认下载文件'}</strong>
              <p class="sb-file-name">{proposal.name || '未命名文件'}</p>
              <ul class="sb-meta">
                <li>来源：{displaySource(proposal.source)}</li>
                <li>格式：{proposal.kind === 'pdf' ? 'PDF' : '文本'}</li>
                <li>大小：{formatSize(proposal.size)}</li>
                <li>目标：{proposalTargetLabel}{planId ? '（同时关联本次备考）' : ''}</li>
              </ul>
              {#if targets.length > 1 && !receipt}
                <label class="sb-target">归属课程
                  <select class="v-input" aria-label="下载文件归属课程" value={targetSpaceId} disabled={busy} onchange={(e) => void changeTarget(e.currentTarget.value)}>
                    {#each targets as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
                  </select>
                </label>
              {/if}
              {#if !receipt}
                <div class="sb-row">
                  <button type="button" class="btn btn-sm btn-primary" disabled={busy} onclick={() => void confirmDownload()}>
                    {busy ? '正在下载…' : '确认下载'}
                  </button>
                  <button type="button" class="btn btn-sm" disabled={busy} onclick={rejectProposal}>取消</button>
                </div>
                <p class="v-hint">下载只保存在内存里，不会打开或运行文件；下载后还要再确认才会导入。</p>
              {:else if receipt.status === 'downloaded'}
                <p class="sb-receipt" role="status">{receipt.message || '已下载到内存，待确认导入。'}</p>
                <div class="sb-row">
                  <button type="button" class="btn btn-sm btn-primary" disabled={busy} onclick={() => void confirmImport()}>
                    {busy ? '正在导入…' : `确认导入到${proposalTargetLabel}`}
                  </button>
                  <button type="button" class="btn btn-sm" disabled={busy} onclick={rejectProposal}>不导入</button>
                </div>
              {:else}
                <p class="sb-receipt" class:is-partial={receipt.status === 'partial'} role="status">{receipt.message}</p>
                <div class="sb-row">
                  {#if receipt.status === 'imported' && receipt.articleId && onOpenArticle}
                    <button type="button" class="btn btn-sm btn-primary" onclick={() => receipt?.articleId && onOpenArticle?.(receipt.articleId)}>
                      打开《{proposal.name}》
                    </button>
                  {/if}
                  <button type="button" class="btn btn-sm" onclick={closeReceipt}>完成</button>
                </div>
              {/if}
            </section>
          {/if}

          <section class="sb-links" aria-label="页面链接">
            <strong>本页链接</strong>
            {#if page.links.length === 0}
              <p class="v-hint">这个页面没有可打开的站内链接或可下载文件。</p>
            {:else}
              <ul>
                {#each page.links as link (link.handle)}
                  <li>
                    {#if link.kind === 'page'}
                      <button type="button" class="link-like" disabled={busy} onclick={() => void navigate('open', link.handle)}>
                        {link.label || '打开本站页面'}
                      </button>
                    {:else if spaceId}
                      <button type="button" class="link-like" disabled={busy} onclick={() => void askDownload(link.handle)}>
                        下载「{link.label || (link.kind === 'pdf' ? 'PDF 文件' : '文本文件')}」
                      </button>
                      <span class="sb-link-kind">{link.kind === 'pdf' ? 'PDF' : '文本'}</span>
                    {:else}
                      <span class="sb-link-kind">{link.kind === 'pdf' ? 'PDF' : '文本'}</span>
                      <span class="v-hint">{link.label || '文件'}：在课程或备考中可下载导入。</span>
                    {/if}
                  </li>
                {/each}
              </ul>
            {/if}
            <p class="v-hint">只会打开当前页列出的同站页面；点击文件先预览下载信息，确认才会下载和导入。</p>
          </section>
        </aside>
      </div>
    {/if}
  {/if}
</section>

<style>
  .study-browser { display: flex; flex-direction: column; gap: 10px; min-width: 0; color: var(--ink); }
  .sb-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .sb-title { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
  .sb-title strong { display: inline-flex; align-items: center; gap: 5px; font-size: 14px; }
  .sb-domain { font-family: var(--mono, ui-monospace, monospace); font-size: 12px; padding: 1px 7px; border-radius: 99px;
    background: var(--green-wash); color: var(--green-800); max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sb-scope { font-size: 11.5px; color: var(--ink-3); }
  .sb-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
  .sb-alert { margin: 0; font-size: 12.5px; }
  .sb-notice { margin: 0; padding: 5px 9px; border-radius: 8px; background: var(--green-wash); color: var(--green-800); font-size: 12px; }
  .sb-start { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--rule); border-radius: 10px; background: var(--paper); }
  .sb-label { font-size: 12px; font-weight: 600; color: var(--ink-2); }
  .sb-url-row { display: flex; gap: 6px; flex-wrap: wrap; }
  .sb-url-row input { flex: 1 1 240px; min-width: 0; }
  .sb-quick-links { display: flex; flex-wrap: wrap; gap: 6px; }
  .sb-scope-line { margin: 0; font-size: 12.5px; color: var(--ink-2); overflow-wrap: anywhere; }
  .sb-fallback { padding: 12px; border: 1px solid var(--rule); border-radius: 10px; background: var(--paper); display: flex; flex-direction: column; gap: 6px; }
  .sb-fallback p { margin: 0; font-size: 13px; line-height: 1.6; }
  .sb-page-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .sb-page-title { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .sb-page-title strong { font-size: 13.5px; overflow-wrap: anywhere; }
  .sb-find { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
  .sb-find input { width: 160px; }
  .sb-find-note { margin: 0; }
  .sb-body { display: grid; grid-template-columns: minmax(0, 1.5fr) minmax(220px, 1fr); gap: 12px; align-items: start; }
  @media (max-width: 900px) { .sb-body { grid-template-columns: minmax(0, 1fr); } }
  .sb-text { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 10px; border: 1px solid var(--rule); border-radius: 10px; background: var(--paper); max-height: 420px; overflow-y: auto; }
  .sb-para { display: flex; align-items: flex-start; gap: 6px; padding: 5px 6px; border-radius: 7px; border: 1px solid transparent; }
  .sb-para.is-hit { background: var(--paper-2); border-color: var(--rule); }
  .sb-para.is-selected { border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule)); background: var(--green-wash); }
  .sb-para p { flex: 1 1 auto; min-width: 0; margin: 0; font-size: 13.5px; line-height: 1.75; white-space: pre-wrap; overflow-wrap: anywhere; }
  .sb-para mark { background: #fde68a; color: inherit; padding: 0 1px; border-radius: 2px; }
  .sb-pick { flex: none; height: auto; padding: 1px 7px; font-size: 11px; white-space: nowrap; opacity: 0.72; }
  .sb-para:hover .sb-pick, .sb-para:focus-within .sb-pick { opacity: 1; }
  .sb-side { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
  .sb-sel, .sb-proposal, .sb-links { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--rule); border-radius: 10px; background: var(--paper); }
  .sb-block-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .sb-sel-text { margin: 0; padding: 6px 8px; border-left: 3px solid var(--green-700); background: var(--paper-2); border-radius: 0 6px 6px 0; font-size: 12.5px; line-height: 1.65; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 180px; overflow-y: auto; }
  .sb-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .sb-proposal p { margin: 0; }
  .sb-file-name { font-weight: 600; font-size: 13px; overflow-wrap: anywhere; }
  .sb-meta { margin: 0; padding-left: 18px; font-size: 12px; line-height: 1.65; color: var(--ink-2); overflow-wrap: anywhere; }
  .sb-target { display: flex; align-items: center; gap: 6px; font-size: 12px; }
  .sb-target select { width: auto; max-width: 100%; }
  .sb-receipt { font-size: 12.5px; line-height: 1.6; color: var(--green-800); }
  .sb-receipt.is-partial { color: var(--ink-2); }
  .sb-links ul { margin: 0; padding-left: 4px; list-style: none; display: flex; flex-direction: column; gap: 5px; }
  .sb-links li { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; font-size: 12.5px; }
  .sb-links .link-like { border: 0; background: none; padding: 0; color: var(--green-700); text-decoration: underline; cursor: pointer; font: inherit; text-align: left; overflow-wrap: anywhere; }
  .sb-links .link-like:disabled { opacity: 0.5; cursor: default; }
  .sb-link-kind { font-size: 10.5px; padding: 0 5px; border-radius: 99px; background: var(--paper-2); color: var(--ink-3); }
</style>
