<script lang="ts">
  import {
    convertFile,
    exportPdfBytes,
    importConvertedToLibrary,
    renderPrintableHtml,
    listSpaces,
    onSpacesChanged,
    type Article,
    type ConvertTarget,
    type ConvertedDocument,
    type MaterialSourceType,
    type StudySpace,
    MAX_IMPORT_LABEL
  } from '../lib';
  import FileName from '../components/FileName.svelte';
  import Icon from '../components/Icon.svelte';
  import SafeMarkdown from '../components/SafeMarkdown.svelte';

  interface Props {
    onOpenArticle: (id: string, page?: number) => void;
    onOpenSpace?: (id: string, tab?: string) => void;
  }

  let { onOpenArticle, onOpenSpace }: Props = $props();

  const ACCEPT_EXTS = '.pdf,.docx,.pptx,.xlsx,.csv,.html,.htm,.txt,.md';

  const SOURCE_TYPE_OPTIONS: Array<{ value: MaterialSourceType; label: string }> = [
    { value: 'article', label: '文章 / 文献' },
    { value: 'textbook', label: '教材 / 专著' },
    { value: 'slides', label: '课件 / PPT' },
    { value: 'notes', label: '笔记 / 讲义' },
    { value: 'exercise', label: '习题 / 试卷' },
    { value: 'other', label: '其他资料' }
  ];

  interface ConvertJob {
    id: string;
    fileName: string;
    fileSize: number;
    target: ConvertTarget;
    status: 'converting' | 'done' | 'error';
    doc?: ConvertedDocument;
    error?: string;
    previewMode: 'render' | 'source';
    importSpaceId: string;
    importSourceType: MaterialSourceType;
    importing: boolean;
    importedArticle?: Article;
    importError?: string;
    copied: boolean;
  }

  let target = $state<ConvertTarget>('markdown');
  let dragging = $state(false);
  let fileInputEl = $state<HTMLInputElement | null>(null);
  let spaces = $state<StudySpace[]>([]);
  let jobs = $state<ConvertJob[]>([]);
  let activePrintJobId = $state<string | null>(null);

  let defaultSpaceId = $state('');
  let defaultSourceType = $state<MaterialSourceType>('notes');

  let copyTimers = new Map<string, ReturnType<typeof setTimeout>>();

  async function loadSpaces() {
    try {
      spaces = await listSpaces();
    } catch {
      // Ignore transient DB errors
    }
  }

  $effect(() => {
    void loadSpaces();
    const unsub = onSpacesChanged(() => {
      void loadSpaces();
    });
    return () => {
      unsub();
      for (const timer of copyTimers.values()) clearTimeout(timer);
      copyTimers.clear();
    };
  });

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function updateJob(id: string, patch: Partial<ConvertJob>) {
    jobs = jobs.map((job) => (job.id === id ? { ...job, ...patch } : job));
  }

  async function processFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0) return;

    const chosenTarget = target;
    for (const file of list) {
      const id = crypto.randomUUID();
      const job: ConvertJob = {
        id,
        fileName: file.name,
        fileSize: file.size,
        target: chosenTarget,
        status: 'converting',
        previewMode: 'render',
        importSpaceId: defaultSpaceId,
        importSourceType: inferSourceType(file.name, defaultSourceType),
        importing: false,
        copied: false
      };
      jobs = [job, ...jobs];

      try {
        const doc = await convertFile(file, chosenTarget);
        updateJob(id, { status: 'done', doc });
        if (chosenTarget === 'pdf') {
          activePrintJobId = id;
        }
      } catch (err) {
        updateJob(id, {
          status: 'error',
          error: err instanceof Error ? err.message : '转换失败，请检查文件格式与内容。'
        });
      }
    }
  }

  function inferSourceType(fileName: string, fallback: MaterialSourceType): MaterialSourceType {
    const lower = fileName.toLowerCase();
    if (lower.endsWith('.pptx')) return 'slides';
    if (lower.endsWith('.pdf')) return 'textbook';
    if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'article';
    if (lower.endsWith('.md') || lower.endsWith('.txt') || lower.endsWith('.docx')) return 'notes';
    return fallback;
  }

  function onFileInputChange(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      void processFiles(input.files);
      input.value = '';
    }
  }

  function onDragOver(e: DragEvent) {
    e.preventDefault();
    dragging = true;
  }

  function onDragLeave(e: DragEvent) {
    e.preventDefault();
    dragging = false;
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    dragging = false;
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      void processFiles(e.dataTransfer.files);
    }
  }

  function downloadMarkdown(job: ConvertJob) {
    if (!job.doc) return;
    const content = job.doc.markdown || job.doc.text || '';
    const mdName = job.doc.fileName.toLowerCase().endsWith('.md')
      ? job.doc.fileName
      : `${job.doc.fileName.replace(/\.[^.]+$/, '')}.md`;
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = mdName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyMarkdown(job: ConvertJob) {
    if (!job.doc) return;
    const content = job.doc.markdown || job.doc.text || '';
    try {
      await navigator.clipboard.writeText(content);
      updateJob(job.id, { copied: true });
      const prev = copyTimers.get(job.id);
      if (prev) clearTimeout(prev);
      copyTimers.set(
        job.id,
        setTimeout(() => {
          updateJob(job.id, { copied: false });
          copyTimers.delete(job.id);
        }, 1800)
      );
    } catch {
      updateJob(job.id, { importError: '无法自动复制到剪贴板，请切换「源码」视图手动复制。' });
    }
  }

  async function handleImportToLibrary(job: ConvertJob) {
    if (!job.doc || job.importing) return;
    updateJob(job.id, { importing: true, importError: undefined });
    try {
      const article = await importConvertedToLibrary(job.doc, {
        ...(job.importSpaceId ? { spaceId: job.importSpaceId } : {}),
        sourceType: job.importSourceType
      });
      updateJob(job.id, { importing: false, importedArticle: article });
    } catch (err) {
      updateJob(job.id, {
        importing: false,
        importError: err instanceof Error ? err.message : '导入阅读器失败，请稍后重试。'
      });
    }
  }

  let exportingPdfJobId = $state('');
  let exportNotice = $state('');

  function printJobAsPdf(job: ConvertJob) {
    if (!job.doc) return;
    activePrintJobId = job.id;
    // Allow Svelte to render the active print sheet before invoking browser print dialog
    requestAnimationFrame(() => {
      window.print();
    });
  }

  async function exportJobPdf(job: ConvertJob) {
    if (!job.doc || exportingPdfJobId) return;
    exportingPdfJobId = job.id;
    exportNotice = '';
    try {
      const printable = job.doc.printable;
      const markdown = printable?.markdown ?? job.doc.markdown ?? job.doc.text ?? '';
      const title = printable?.title || job.doc.title || job.fileName.replace(/\.[^.]+$/, '');
      const html = await renderPrintableHtml(markdown, '', title);
      let result: Awaited<ReturnType<typeof exportPdfBytes>> = null;
      try {
        result = await exportPdfBytes(html, { title, timeoutMs: 90000 });
      } catch (err) {
        throw new Error(err instanceof Error ? err.message : 'PDF 生成失败');
      }
      if (!result) {
        exportNotice = '当前环境没有本地 PDF 服务，已改用打印预览，请在打印中选择「另存为 PDF」。';
        printJobAsPdf(job);
        return;
      }
      const blob = new Blob([result.bytes.slice().buffer], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 80) || '文档'}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      exportNotice = `已生成 PDF 文件，可在下载文件夹查看。`;
    } catch (err) {
      exportNotice = err instanceof Error && err.message ? err.message : 'PDF 生成失败，请改用打印预览。';
    } finally {
      exportingPdfJobId = '';
    }
  }

  function removeJob(id: string) {
    jobs = jobs.filter((j) => j.id !== id);
    if (activePrintJobId === id) {
      const nextPdf = jobs.find((j) => j.status === 'done' && j.target === 'pdf');
      activePrintJobId = nextPdf?.id ?? null;
    }
  }

  function clearAllJobs() {
    jobs = [];
    activePrintJobId = null;
  }

  let activePrintJob = $derived.by(() => {
    if (activePrintJobId) {
      const found = jobs.find((j) => j.id === activePrintJobId && j.status === 'done' && j.doc);
      if (found) return found;
    }
    return jobs.find((j) => j.status === 'done' && j.target === 'pdf' && j.doc) ?? null;
  });
</script>

<div class="page">
  <header class="page-head no-print" data-tour="convert-head">
    <div class="head-main">
      <h1 class="page-title">文档转换</h1>
      <p class="page-subtitle">
        纯浏览器本地解析 PDF、Word、PPT、Excel、CSV、HTML、TXT 与 Markdown，文件绝不上传服务器。
      </p>
    </div>

    {#if jobs.length > 0}
      <button type="button" class="btn btn-sm btn-ghost" onclick={clearAllJobs}><Icon name="trash" size={16} />
        清空转换列表 ({jobs.length})
      </button>
    {/if}
  </header>

  {#if exportNotice}
    <p class="alert alert-info no-print" role="status" style="margin-bottom:12px">{exportNotice}</p>
  {/if}

  <!-- Converter configuration & dropzone -->
  <section class="tile-card drop-section no-print" aria-label="选择文件与转换格式" data-tour="convert-drop">
    <div class="target-bar">
      <div class="target-label-group">
        <span class="field-label">目标格式</span>
        <div class="target-switch" role="group" aria-label="选择转换目标格式">
          <button
            type="button"
            class="target-btn"
            class:is-active={target === 'markdown'}
            aria-pressed={target === 'markdown'}
            onclick={() => (target = 'markdown')}
          >
            <Icon name="convert" size={14} />
            <span>Markdown (.md)</span>
          </button>
          <button
            type="button"
            class="target-btn"
            class:is-active={target === 'pdf'}
            aria-pressed={target === 'pdf'}
            onclick={() => (target = 'pdf')}
          >
            <Icon name="library" size={14} />
            <span>排版 PDF（打印另存）</span>
          </button>
        </div>
      </div>

      <span class="local-pill">纯前端零上传 · 离线可用</span>
    </div>

    <div
      class="dropzone"
      class:is-dragging={dragging}
      role="button"
      tabindex="0"
      aria-label="点击或拖拽文档到此处开始本地转换"
      onclick={() => fileInputEl?.click()}
      onkeydown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          fileInputEl?.click();
        }
      }}
      ondragover={onDragOver}
      ondragleave={onDragLeave}
      ondrop={onDrop}
    >
      <input
        bind:this={fileInputEl}
        type="file"
        class="sr-only"
        accept={ACCEPT_EXTS}
        multiple
        onchange={onFileInputChange}
      />

      <div class="drop-icon" aria-hidden="true">
        <Icon name="upload" size={26} />
      </div>
      <p class="drop-title">
        {dragging ? '松开鼠标立即开始本地转换' : '拖拽文件到此处，或点击选择本地文档'}
      </p>
      <p class="drop-sub">
        支持 <code>.pdf</code> <code>.docx</code> <code>.pptx</code> <code>.xlsx</code>
        <code>.csv</code> <code>.html</code> <code>.txt</code> <code>.md</code>（单文件上限 {MAX_IMPORT_LABEL}，支持批量选择）
      </p>
    </div>

    <div class="default-import-row">
      <span class="hint-text">入库默认归属：</span>
      <label class="sr-only" for="default-import-space">默认目标课程</label>
      <select id="default-import-space" class="field-select mini-select" bind:value={defaultSpaceId}>
        <option value="">仅存入书架（暂不分配课程）</option>
        {#each spaces as sp (sp.id)}
          <option value={sp.id}>{sp.name}</option>
        {/each}
      </select>

      <label class="sr-only" for="default-import-source-type">默认资料类型</label>
      <select id="default-import-source-type" class="field-select mini-select" bind:value={defaultSourceType}>
        {#each SOURCE_TYPE_OPTIONS as opt (opt.value)}
          <option value={opt.value}>{opt.label}</option>
        {/each}
      </select>
    </div>
  </section>

  <!-- Conversion results -->
  {#if jobs.length === 0}
    <section class="tile-card empty-guide no-print" aria-label="文档转换说明">
      <h2 class="guide-title">本地转换能做什么？</h2>
      <div class="guide-cols">
        <div class="guide-item">
          <h3>提取干净 Markdown</h3>
          <p>把 PDF 讲义、Word 文档、PPT 幻灯片和 Excel/CSV 表格转成结构化 Markdown，随时复制、下载或交给 AI 伴读。</p>
        </div>
        <div class="guide-item">
          <h3>一键排版导出 PDF</h3>
          <p>使用「排版 PDF」模式生成清晰 A4 打印预览（保留标题、段落、表格与代码块），点击按钮直接通过浏览器另存为 PDF。</p>
        </div>
        <div class="guide-item">
          <h3>直接入库开始学习</h3>
          <p>转换完成后可一键导入书架或指定课程，立即在沉浸阅读器中点词查释义、做摘录与双语对照。</p>
        </div>
      </div>
    </section>
  {:else}
    <section class="jobs-list no-print" aria-label="转换结果列表" data-tour="convert-jobs">
      {#each jobs as job (job.id)}
        <article class="tile-card job-card">
          <div class="job-head">
            <div class="job-title-wrap">
              <div class="job-badges">
                <span class="target-tag" class:is-pdf={job.target === 'pdf'}>
                  {job.target === 'pdf' ? '排版 PDF' : 'Markdown'}
                </span>
                {#if job.status === 'converting'}
                  <span class="status-tag is-pending">正在解析…</span>
                {:else if job.status === 'done'}
                  <span class="status-tag is-done">转换完成</span>
                {:else}
                  <span class="status-tag is-error">转换失败</span>
                {/if}
                {#if job.doc?.pageCount}
                  <span class="meta-pill">共 {job.doc.pageCount} 页</span>
                {/if}
                <span class="meta-pill">{formatBytes(job.doc ? job.doc.size : job.fileSize)}</span>
              </div>
              <h2 class="job-title">
                {#if job.doc?.title}
                  {job.doc.title}
                {:else}
                  <FileName name={job.fileName} />
                {/if}
              </h2>
              <p class="job-sub" title={job.fileName}>
                <span>源文件：</span>
                <FileName name={job.fileName} />
              </p>
            </div>

            <button
              type="button"
              class="icon-btn"
              aria-label="移除该转换记录"
              onclick={() => removeJob(job.id)}
            >
              <Icon name="close" size={16} />
            </button>
          </div>

          {#if job.status === 'error'}
            <div class="alert alert-error" role="alert">{job.error}</div>
          {:else if job.status === 'done' && job.doc}
            <!-- Primary action toolbar -->
            <div class="job-actions">
              <button type="button" class="btn btn-sm" onclick={() => downloadMarkdown(job)}>
                <Icon name="upload" size={14} />
                <span>下载 .md</span>
              </button>

              <button type="button" class="btn btn-sm" onclick={() => void copyMarkdown(job)}>
                <Icon name={job.copied ? 'check' : 'copy'} size={14} />
                <span>{job.copied ? '已复制全文' : '复制 Markdown'}</span>
              </button>

              {#if job.target === 'pdf'}
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  disabled={exportingPdfJobId === job.id}
                  onclick={() => void exportJobPdf(job)}
                ><Icon name="convert" size={16} />
                  <span>{exportingPdfJobId === job.id ? '正在生成 PDF…' : '生成 PDF 文件'}</span>
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  onclick={() => printJobAsPdf(job)}
                ><Icon name="external" size={16} />
                  <span>打印 / 另存为 PDF</span>
                </button>
              {:else}
                <button
                  type="button"
                  class="btn btn-sm"
                  onclick={() => printJobAsPdf(job)}
                ><Icon name="archive" size={16} />
                  <span>排版打印 PDF</span>
                </button>
              {/if}

              <div class="preview-switch" role="group" aria-label="切换预览模式">
                <button
                  type="button"
                  class="switch-btn"
                  class:is-active={job.previewMode === 'render'}
                  onclick={() => updateJob(job.id, { previewMode: 'render' })}
                >
                  {job.target === 'pdf' ? '排版预览' : '安全预览'}
                </button>
                <button
                  type="button"
                  class="switch-btn"
                  class:is-active={job.previewMode === 'source'}
                  onclick={() => updateJob(job.id, { previewMode: 'source' })}
                >
                  Markdown 源码
                </button>
              </div>
            </div>

            <!-- Import to library bar -->
            <div class="import-bar">
              {#if job.importedArticle}
                <div class="imported-success">
                  <span class="imported-text">
                    <Icon name="check" size={15} />
                    已入库：《{job.importedArticle.title}》
                  </span>
                  <div class="imported-btns">
                    <button
                      type="button"
                      class="btn btn-sm btn-primary"
                      onclick={() => onOpenArticle(job.importedArticle!.id, 1)}
                    >
                      <Icon name="library" size={16} />立即阅读
                    </button>
                    {#if job.importedArticle.spaceId && onOpenSpace}
                      <button
                        type="button"
                        class="btn btn-sm"
                        onclick={() => onOpenSpace?.(job.importedArticle!.spaceId!, 'materials')}
                      ><Icon name="lesson" size={16} />
                        进入课程
                      </button>
                    {/if}
                  </div>
                </div>
              {:else}
                <div class="import-controls">
                  <label class="sr-only" for="space-{job.id}">入库课程</label>
                  <select
                    id="space-{job.id}"
                    class="field-select mini-select"
                    value={job.importSpaceId}
                    onchange={(e) =>
                      updateJob(job.id, { importSpaceId: (e.currentTarget as HTMLSelectElement).value })}
                  >
                    <option value="">存入总书架（不归属课程）</option>
                    {#each spaces as sp (sp.id)}
                      <option value={sp.id}>{sp.name}</option>
                    {/each}
                  </select>

                  <label class="sr-only" for="stype-{job.id}">资料分类</label>
                  <select
                    id="stype-{job.id}"
                    class="field-select mini-select"
                    value={job.importSourceType}
                    onchange={(e) =>
                      updateJob(job.id, {
                        importSourceType: (e.currentTarget as HTMLSelectElement).value as MaterialSourceType
                      })}
                  >
                    {#each SOURCE_TYPE_OPTIONS as opt (opt.value)}
                      <option value={opt.value}>{opt.label}</option>
                    {/each}
                  </select>

                  <button
                    type="button"
                    class="btn btn-sm btn-accent"
                    disabled={job.importing}
                    onclick={() => void handleImportToLibrary(job)}
                  ><Icon name="upload" size={16} />
                    {job.importing ? '正在入库…' : '一键导入阅读器'}
                  </button>
                </div>
              {/if}
            </div>

            {#if job.importError}
              <div class="alert alert-error" role="alert">{job.importError}</div>
            {/if}

            <!-- Live Safe Preview -->
            <div class="preview-box" class:is-paper={job.target === 'pdf' && job.previewMode === 'render'}>
              {#if job.previewMode === 'source'}
                <pre class="source-pre"><code>{job.doc.markdown}</code></pre>
              {:else if job.target === 'pdf' && job.doc.printable}
                <div class="paper-preview">
                  <header class="paper-header">
                    <h1 class="paper-title">{job.doc.printable.title}</h1>
                    <p class="paper-meta">
                      <span>来源文件：</span>
                      <FileName name={job.doc.sourceFileName} />
                      {#if job.doc.pageCount}<span> · 预计 {job.doc.pageCount} 页</span>{/if}
                    </p>
                  </header>
                  {#if job.doc.printable.markdown.trim()}
                    <SafeMarkdown source={job.doc.printable.markdown} />
                  {:else}
                    {#each job.doc.printable.blocks as blk, bIdx (bIdx)}
                      {#if blk.type === 'h1'}
                        <h1 class="blk-h1">{blk.text}</h1>
                      {:else if blk.type === 'h2'}
                        <h2 class="blk-h2">{blk.text}</h2>
                      {:else if blk.type === 'h3'}
                        <h3 class="blk-h3">{blk.text}</h3>
                      {:else if blk.type === 'quote'}
                        <blockquote class="blk-quote">{blk.text}</blockquote>
                      {:else if blk.type === 'pre'}
                        <pre class="blk-pre"><code>{blk.text}</code></pre>
                      {:else if blk.type === 'li'}
                        <p class="blk-li">• {blk.text}</p>
                      {:else}
                        <p class="blk-p">{blk.text}</p>
                      {/if}
                    {/each}
                  {/if}
                </div>
              {:else}
                <SafeMarkdown source={job.doc.markdown} />
              {/if}
            </div>
          {/if}
        </article>
      {/each}
    </section>
  {/if}

  <!-- Dedicated clean print sheet (only visible when printing via @media print in app.css) -->
  {#if activePrintJob?.doc}
    {@const printable = activePrintJob.doc.printable ?? {
      title: activePrintJob.doc.title,
      markdown: activePrintJob.doc.markdown,
      blocks: activePrintJob.doc.blocks,
      pages: activePrintJob.doc.pages
    }}
    <section class="print-sheet print-only" aria-label="排版打印输出区">
      <header class="print-doc-header">
        <h1>{printable.title}</h1>
        <p class="print-doc-meta">
          由 Learning OS 本地排版导出 · 源文件：{activePrintJob.doc.sourceFileName}
        </p>
      </header>
      {#if printable.markdown.trim()}
        <SafeMarkdown source={printable.markdown} />
      {:else}
        {#each printable.blocks as blk, bIdx (bIdx)}
          {#if blk.type === 'h1'}
            <h1>{blk.text}</h1>
          {:else if blk.type === 'h2'}
            <h2>{blk.text}</h2>
          {:else if blk.type === 'h3'}
            <h3>{blk.text}</h3>
          {:else if blk.type === 'quote'}
            <blockquote>{blk.text}</blockquote>
          {:else if blk.type === 'pre'}
            <pre><code>{blk.text}</code></pre>
          {:else if blk.type === 'li'}
            <p>• {blk.text}</p>
          {:else}
            <p>{blk.text}</p>
          {/if}
        {/each}
      {/if}
    </section>
  {/if}
</div>

<style>
  .page {
    max-width: var(--content-max, 1680px);
    width: 100%;
    margin: 0 auto;
    padding: 28px var(--page-gutter, 48px) 72px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .page-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .page-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(32px, 3.2vw, 43.7px); line-height: 1.1;
    font-weight: 700;
    letter-spacing: -0.015em;
    color: var(--ink);
  }

  .page-subtitle {
    margin: 6px 0 0;
    font-size: 14px;
    color: var(--ink-2);
  }

  /* Drop section */
  .drop-section {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .target-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .target-label-group {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .field-label {
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .target-switch {
    display: inline-flex;
    padding: 3px;
    border-radius: 11px;
    background: var(--paper-2);
    border: 0;
    gap: 2px;
  }

  .target-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 14px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-2);
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .target-btn:hover {
    color: var(--ink);
  }

  .target-btn.is-active {
    background: var(--card);
    color: var(--green-800);
    font-weight: 600;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
  }

  .local-pill {
    font-size: 12px;
    font-weight: 600;
    padding: 4px 11px;
    border-radius: 99px;
    background: var(--success-wash);
    color: var(--success);
  }

  .dropzone {
    border: 2px dashed var(--rule-strong);
    border-radius: 14px;
    background: var(--paper-2);
    padding: 32px 20px;
    text-align: center;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .dropzone:hover,
  .dropzone.is-dragging {
    border-color: var(--green-700);
    background: var(--green-wash);
  }

  .drop-icon {
    width: 52px;
    height: 52px;
    border-radius: 14px;
    background: var(--card);
    border: 0;
    color: var(--green-800);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-bottom: 4px;
  }

  .drop-title {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: var(--ink);
  }

  .drop-sub {
    margin: 0;
    font-size: 13px;
    color: var(--ink-2);
    line-height: 1.6;
  }

  .drop-sub code {
    font-family: var(--font-mono);
    font-size: 11.5px;
    padding: 1px 5px;
    border-radius: 5px;
    background: var(--card);
    border: 1px solid var(--rule);
    color: var(--ink);
  }

  .default-import-row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    padding-top: 6px;
    border-top: 1px solid var(--rule);
  }

  .hint-text {
    font-size: 12.5px;
    color: var(--ink-3);
    font-weight: 500;
  }

  .mini-select {
    width: auto;
    min-width: 165px;
    padding: 6px 10px;
    font-size: 13px;
  }

  /* Empty guide */
  .empty-guide {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .guide-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .guide-cols {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 14px;
  }

  .guide-item {
    padding: 14px 16px;
    border-radius: 12px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }

  .guide-item h3 {
    margin: 0 0 6px;
    font-size: 14.5px;
    font-weight: 600;
    color: var(--ink);
  }

  .guide-item p {
    margin: 0;
    font-size: 13px;
    color: var(--ink-2);
    line-height: 1.6;
  }

  /* Job list */
  .jobs-list {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .job-card {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .job-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .job-title-wrap {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .job-badges {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .target-tag {
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 11.5px;
    font-weight: 600;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .target-tag.is-pdf {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .status-tag {
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 11.5px;
    font-weight: 600;
  }

  .status-tag.is-pending {
    background: var(--paper-2);
    color: var(--ink-2);
  }

  .status-tag.is-done {
    background: var(--success-wash);
    color: var(--success);
  }

  .status-tag.is-error {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .meta-pill {
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 11.5px;
    background: var(--paper-2);
    color: var(--ink-3);
  }

  .job-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
    word-break: break-word;
  }

  .job-sub {
    margin: 0;
    min-width: 0;
    max-width: 100%;
    display: flex;
    align-items: baseline;
    gap: 2px;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .job-sub > span {
    flex-shrink: 0;
  }

  .paper-meta {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 2px;
    min-width: 0;
  }

  .paper-meta > span {
    flex-shrink: 0;
  }

  .job-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .preview-switch {
    margin-left: auto;
    display: inline-flex;
    padding: 2px;
    border-radius: 9px;
    background: var(--paper-2);
    border: 0;
  }

  .switch-btn {
    padding: 4px 10px;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 500;
    color: var(--ink-2);
  }

  .switch-btn.is-active {
    background: var(--card);
    color: var(--green-800);
    font-weight: 600;
  }

  /* Import bar */
  .import-bar {
    padding: 11px 14px;
    border-radius: 12px;
    background: var(--paper-2);
    border: 0;
  }

  .import-controls {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .imported-success {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .imported-text {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--success);
  }

  .imported-btns {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }

  /* Preview area */
  .preview-box {
    max-height: 460px;
    overflow-y: auto;
    padding: 16px 18px;
    border-radius: 12px;
    border: 0;
    background: var(--paper-2);
  }

  .preview-box.is-paper {
    background: var(--card);
    box-shadow: var(--shadow);
    padding: 24px 28px;
  }

  .paper-preview {
    max-width: 720px;
    margin: 0 auto;
  }

  .paper-header {
    padding-bottom: 14px;
    margin-bottom: 18px;
    border-bottom: 2px solid var(--rule);
  }

  .paper-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 600;
    color: var(--ink);
  }

  .paper-meta {
    margin: 6px 0 0;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .source-pre {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 12.5px;
    line-height: 1.6;
    white-space: pre-wrap;
    word-break: break-word;
    color: var(--ink);
  }

  .blk-h1,
  .blk-h2,
  .blk-h3 {
    font-family: var(--font-display);
    color: var(--ink);
    margin: 1em 0 0.45em;
  }

  .blk-p,
  .blk-li {
    margin: 0.55em 0;
    line-height: 1.7;
    color: var(--ink);
  }

  .blk-quote {
    margin: 0.7em 0;
    padding: 8px 14px;
    border-left: 3px solid var(--accent);
    background: var(--paper-2);
    color: var(--ink-2);
  }

  .blk-pre {
    margin: 0.7em 0;
    padding: 12px;
    border-radius: 8px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    overflow-x: auto;
    font-family: var(--font-mono);
    font-size: 12.5px;
  }

  /* Print-only sheet (hidden on screen, shown by app.css @media print) */
  .print-only {
    display: none;
  }

  .print-doc-header {
    margin-bottom: 16px;
    padding-bottom: 10px;
    border-bottom: 1.5px solid #cccccc;
  }

  .print-doc-header h1 {
    margin: 0;
    font-size: 20pt;
  }

  .print-doc-meta {
    margin: 4px 0 0;
    font-size: 9.5pt;
    color: #555555;
  }

  @media (max-width: 780px) {
    .guide-cols {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 719px) {
    .page {
      padding: 18px 16px 40px;
    }

    .page-title {
      font-size: 24px;
    }

    .preview-switch {
      margin-left: 0;
    }

    .mini-select {
      width: 100%;
    }
  }
</style>
