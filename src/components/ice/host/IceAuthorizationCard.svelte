<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Icon, { type IconName } from '../../Icon.svelte';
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
  let expanded = $state<Record<string, boolean>>({});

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
    diff: '改动摘要',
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
    englishExam: '英语推送方向',
    englishLimit: '每日英文篇数',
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
    'destination',
    'sourcePath',
    'outputPath',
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
    'englishExam',
    'englishLimit',
    'enabled',
    'manager',
    'package',
    'command'
  ];

  const FILE_OPS: Record<string, { badge: string; verb: string; action: string; }> = {
    create: { badge: '创建文件', verb: '要创建文件', action: '创建新文件' },
    edit: { badge: '编辑文件', verb: '要编辑文件', action: '编辑文件' },
    overwrite: { badge: '覆盖文件', verb: '要覆盖文件', action: '覆盖文件' },
    append: { badge: '追加内容', verb: '要追加到文件', action: '追加内容' },
    move: { badge: '移动文件', verb: '要移动文件', action: '移动 / 重命名' },
    delete: { badge: '删除文件', verb: '要删除文件', action: '删除文件' },
    undo: { badge: '撤销修改', verb: '要撤销修改', action: '撤销文件修改' }
  };

  const PREVIEW_LINE_LIMIT = 8;
  const PREVIEW_CHAR_LIMIT = 420;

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

  interface AuthCell {
    key: string;
    label: string;
    value: string;
  }

  interface AuthPreviewBlock {
    key: string;
    label: string;
    text: string;
  }

  interface AuthExtraRow {
    key: string;
    label: string;
    value: string;
    mono: boolean;
  }

  interface AuthView {
    tone: 'info' | 'danger';
    icon: IconName;
    headline: string;
    subline: string;
    badge: string;
    cells: AuthCell[];
    previewBlocks: AuthPreviewBlock[];
    diff: string;
    impact: string;
    note: string;
    rows: AuthExtraRow[];
    scopeHint: string;
  }

  function buildAuthView(request: IceAuthorizationRequest, capabilityLabel: string): AuthView {
    const params = request.params ?? {};
    const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
    const capability = request.capability ?? '';
    const rawOperation = typeof params.operation === 'string' ? params.operation : '';
    const fileOp = rawOperation && rawOperation in FILE_OPS
      ? rawOperation
      : capability === 'files.delete' ? 'delete'
        : capability === 'files.move' ? 'move'
          : capability === 'files.undo' ? 'undo'
            : capability === 'files.write' || capability === 'files.create' ? 'create'
              : capability === 'files.edit' ? 'edit'
                : '';
    const meta = fileOp ? FILE_OPS[fileOp] : undefined;
    const path = text(params.path) || text(params.sourcePath) || text(params.outputPath);
    const destination = text(params.destination);
    const manager = text(params.manager);
    const pkg = text(params.package);
    const install = capability === 'deps.install' || (Boolean(manager) && Boolean(pkg));
    const title = text(request.title);
    const label = text(capabilityLabel);
    const purpose = text(params.purpose);
    const previewRaw = text(params.preview);
    const contentRaw = text(params.content);
    const markdownRaw = text(params.markdown);
    const bodyLength = Math.max(previewRaw.length, contentRaw.length, markdownRaw.length);
    const consumed = new Set<string>();

    let headline = title || '需要你的确认';
    let subline = '';
    let badge = '需要确认';
    let icon: IconName = 'lock';
    const hasFileTarget = Boolean(meta && (path || destination));

    if (meta && hasFileTarget) {
      headline = fileOp === 'move' && path && destination
        ? `${meta.verb}：${path} → ${destination}`
        : `${meta.verb}：${fileOp === 'move' && destination ? destination : path}`;
      subline = title && title !== headline ? title : '文件操作';
      badge = meta.badge;
      icon = fileOp === 'delete' ? 'trash' : 'note';
    } else if (install && pkg) {
      headline = `要安装依赖：${pkg}`;
      subline = title && title !== headline ? title : 'Ice 独立依赖目录';
      badge = '安装依赖';
      icon = 'command';
    } else if (label && label !== capability && label.length <= 14) {
      badge = label;
      subline = label !== headline ? label : '';
    }

    const cells: AuthCell[] = [];
    if (meta && hasFileTarget) {
      consumed.add('operation');
      cells.push({ key: 'operation', label: '操作', value: meta.action });
      if (fileOp === 'move') {
        if (path) {
          cells.push({ key: 'path', label: '源文件', value: path });
          consumed.add('path');
          consumed.add('sourcePath');
        }
        if (destination) {
          cells.push({ key: 'destination', label: '目标路径', value: destination });
          consumed.add('destination');
        }
      } else {
        if (path) {
          cells.push({ key: 'path', label: '路径', value: path });
          consumed.add('path');
          consumed.add('sourcePath');
          consumed.add('outputPath');
        }
        if (purpose) {
          cells.push({ key: 'purpose', label: '用途', value: purpose });
          consumed.add('purpose');
        } else if (fileOp !== 'delete' && fileOp !== 'undo') {
          const numericChars = typeof params.chars === 'number' && Number.isFinite(params.chars) ? params.chars : 0;
          const chars = numericChars || bodyLength;
          if (chars > 0) {
            cells.push({ key: 'chars', label: '内容大小', value: `约 ${Math.round(chars).toLocaleString('zh-CN')} 字` });
            consumed.add('chars');
          }
        }
      }
    } else if (install && pkg) {
      consumed.add('manager');
      consumed.add('package');
      cells.push({ key: 'manager', label: '包管理器', value: manager || '未指定' });
      cells.push({ key: 'package', label: '依赖包', value: pkg });
      if (purpose) {
        cells.push({ key: 'purpose', label: '用途', value: purpose });
        consumed.add('purpose');
      }
    }

    const previewBlocks: AuthPreviewBlock[] = [];
    const seenBody = new Set<string>();
    const addBlock = (key: string, blockLabel: string) => {
      const raw = text(params[key]);
      if (!raw) return;
      consumed.add(key);
      if (seenBody.has(raw)) return;
      seenBody.add(raw);
      previewBlocks.push({ key, label: blockLabel, text: raw });
    };
    addBlock('preview', '内容预览');
    addBlock('content', '文件内容');
    addBlock('markdown', '笔记内容');

    let diff = '';
    const rawDiff = text(params.diff);
    consumed.add('diff');
    if (rawDiff && !seenBody.has(rawDiff)) diff = rawDiff;

    const rows: AuthExtraRow[] = [];
    const keys = Object.keys(params);
    const ordered = [
      ...PARAM_ORDER.filter((key) => keys.includes(key)),
      ...keys.filter((key) => !PARAM_ORDER.includes(key))
    ];
    const seenRows = new Set<string>();
    for (const key of ordered) {
      if (consumed.has(key)) continue;
      if (key === 'scope' && (params[key] === 'once' || params[key] === 'session')) continue;
      if (key === 'chars' && typeof params.chars === 'number') continue;
      if (key === 'summary' && seenBody.has(text(params.summary))) continue;
      const value = displayValue(key, params[key]).trim();
      if (!value) continue;
      const dedupe = `${key}:${value}`;
      if (seenRows.has(dedupe)) continue;
      seenRows.add(dedupe);
      rows.push({
        key,
        label: PARAM_LABELS[key] ?? key,
        value,
        mono: key === 'command' || key === 'content' || key === 'markdown' || key === 'diff'
      });
    }

    const tone: 'info' | 'danger' = fileOp === 'delete' ? 'danger' : 'info';
    let impact = '';
    let note = '';
    if (fileOp === 'delete') {
      impact = '删除后工作区中不再保留这个文件，已经导出的文件需要重新导出。';
    } else if (fileOp === 'overwrite' || fileOp === 'edit') {
      note = '已有内容会保留旧版本，可随时撤销。';
    } else if (fileOp === 'move') {
      note = '移动后原路径不再保留这个文件，可随后撤销。';
    } else if (fileOp === 'undo') {
      note = '只撤销上一次操作，恢复原文件内容。';
    } else if (meta && hasFileTarget) {
      note = fileOp === 'create'
        ? '文件会先保存到 Ice 本地工作区（应用数据目录的 files 文件夹）；生成后点聊天里的文件卡片即可打开预览，并用「保存到本地…」选择电脑上的保存位置，或保存到资料库。'
        : '只有点击允许后才会写入完整内容。';
    }
    const scopeHint =
      (install
        ? '「允许本次会话」在本次对话中不再逐次询问；「允许本次」只执行当前这一步。'
        : '「允许本次会话」在本次对话中，同类操作不再逐次询问；「允许本次」只执行当前这一步。')
      + (fileOp === 'delete' ? '拒绝或关闭不会删除任何内容。' : '拒绝或关闭不会产生任何改动。');

    return {
      tone,
      icon,
      headline,
      subline,
      badge,
      cells,
      previewBlocks,
      diff,
      impact,
      note,
      rows,
      scopeHint
    };
  }

  function previewInfo(text: string) {
    const normalized = text.replace(/\r\n?/g, '\n');
    const lines = normalized.split('\n');
    let clippedText = normalized;
    if (lines.length > PREVIEW_LINE_LIMIT) clippedText = lines.slice(0, PREVIEW_LINE_LIMIT).join('\n');
    else if (normalized.length > PREVIEW_CHAR_LIMIT) clippedText = normalized.slice(0, PREVIEW_CHAR_LIMIT);
    return {
      normalized,
      clippedText,
      clipped: clippedText !== normalized,
      totalLines: lines.length,
      totalChars: normalized.trim().length
    };
  }

  type FormatOptionId = 'html' | 'markdown' | 'pdf';

  interface FormatOption {
    id: FormatOptionId;
    title: string;
    ext: string;
    description: string;
  }

  interface FormatChoiceView {
    skill: string;
    recommended: FormatOptionId;
    reason: string;
  }

  const FORMAT_OPTIONS: readonly FormatOption[] = [
    { id: 'html', title: 'HTML 文档', ext: '.html', description: '应用内直接预览，公式、图示与分节排版最清晰' },
    { id: 'markdown', title: 'Markdown', ext: '.md', description: '纯文本，方便继续编辑、整理或同步到笔记软件' },
    { id: 'pdf', title: 'PDF 文档', ext: '.pdf', description: '直接打印、提交或分享，版式固定' }
  ];
  const FORMAT_OPTION_IDS = new Set<string>(FORMAT_OPTIONS.map((option) => option.id));

  function buildFormatChoice(request: IceAuthorizationRequest): FormatChoiceView | null {
    if (request.capability !== 'document.format') return null;
    const params = request.params ?? {};
    const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
    const recommended = text(params.recommended);
    return {
      skill: text(params.skill) || '学习文档',
      recommended: FORMAT_OPTION_IDS.has(recommended) ? recommended as FormatOptionId : 'html',
      reason: text(params.reason) || '根据你的请求，这个格式最适合当前文档。'
    };
  }

  function formatLabel(id: FormatOptionId): string {
    const option = FORMAT_OPTIONS.find((item) => item.id === id);
    return option ? `${option.title}（${option.ext}）` : id;
  }

  let view = $derived(buildAuthView(request, capabilityLabel));
  let formatView = $derived(buildFormatChoice(request));

  function chooseFormat(id: FormatOptionId) {
    decide({ approved: true, scope: 'once', choice: id });
  }

  onMount(() => {
    if (embedded) return;
    void tick().then(() => cardEl?.focus());
  });

  function decide(decision: IceAuthorizationDecision) {
    if (busy) return;
    busy = true;
    onDecision(decision);
  }

  function deny() {
    decide({ approved: false, message: '已拒绝' });
  }

  function toggleExpanded(key: string) {
    expanded = { ...expanded, [key]: !expanded[key] };
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      deny();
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
      onclick={deny}
    ></div>
  {/if}
  <div
    class="ice-auth-card"
    class:is-danger={!formatView && view.tone === 'danger'}
    class:is-format={Boolean(formatView)}
    role="alertdialog"
    aria-modal={embedded ? undefined : 'true'}
    aria-labelledby="ice-auth-title"
    aria-describedby="ice-auth-desc"
    tabindex="-1"
    bind:this={cardEl}
    onkeydown={onKeydown}
  >
    <header class="auth-head">
      <span class="auth-mark" class:is-danger={!formatView && view.tone === 'danger'} aria-hidden="true">
        <Icon name={formatView ? 'note' : view.icon} size={16} />
      </span>
      <div class="auth-head-text">
        <strong id="ice-auth-title">{formatView ? '选择生成格式' : view.headline}</strong>
        {#if formatView}
          <span class="auth-sub">《{formatView.skill}》只生成你选择的这一种格式</span>
        {:else if view.subline}
          <span class="auth-sub">{view.subline}</span>
        {/if}
      </div>
      {#if formatView}
        <span class="auth-badge">生成前确认</span>
      {:else if view.badge}
        <span class="auth-badge" class:is-danger={view.tone === 'danger'}>{view.badge}</span>
      {/if}
    </header>

    {#if formatView}
      <div class="auth-format-reco" role="note">
        <span class="auth-format-reco-label">推荐理由</span>
        <p><strong>推荐 {formatLabel(formatView.recommended)}</strong>：{formatView.reason}</p>
      </div>
      <div class="auth-format-list" role="group" aria-label="选择生成格式">
        {#each FORMAT_OPTIONS as option (option.id)}
          {@const isRecommended = option.id === formatView.recommended}
          <button
            type="button"
            class="auth-format-option"
            class:is-recommended={isRecommended}
            data-format-choice={option.id}
            data-recommended={isRecommended ? 'true' : undefined}
            disabled={busy}
            onclick={() => chooseFormat(option.id)}
          >
            <span class="auth-format-main">
              <span class="auth-format-title">{option.title}<small>（{option.ext}）</small></span>
              <span class="auth-format-desc">{option.description}</span>
            </span>
            {#if isRecommended}
              <span class="auth-format-badge">推荐</span>
            {/if}
          </button>
        {/each}
      </div>
      <p id="ice-auth-desc" class="auth-hint">点选一个格式后立即开始生成，只写入这一种格式；Esc 或取消不会生成任何文件。</p>
      <footer class="auth-actions">
        <div class="auth-reject">
          <button type="button" class="auth-btn is-ghost" disabled={busy} onclick={deny}>
            <Icon name="close" size={14} />取消
          </button>
          <kbd class="auth-kbd" aria-hidden="true">Esc</kbd>
        </div>
      </footer>
    {:else}
      {#if view.cells.length > 0}
        <div class="auth-summary" data-auth-summary>
          {#each view.cells as cell (cell.key)}
            <div class="auth-cell" data-auth-key={cell.key}>
              <span>{cell.label}</span>
              <strong title={cell.value}>{cell.value}</strong>
            </div>
          {/each}
        </div>
      {/if}

      {#if view.diff}
        <div class="auth-diff" data-auth-key="diff">
          <span class="auth-diff-label">改动摘要</span>
          <p>{view.diff}</p>
        </div>
      {/if}

      {#each view.previewBlocks as block (block.key)}
        {@const info = previewInfo(block.text)}
        {@const isOpen = Boolean(expanded[block.key])}
        <section class="auth-preview" data-auth-key={block.key} aria-label={block.label}>
          <header class="auth-preview-head">
            <span>{block.label}</span>
            {#if info.clipped}
              <button
                type="button"
                class="auth-preview-toggle"
                aria-expanded={isOpen}
                onclick={() => toggleExpanded(block.key)}
              >
                {isOpen ? '收起' : '展开全部'}
                <Icon name={isOpen ? 'chevron-up' : 'chevron-down'} size={12} />
              </button>
            {:else}
              <small>{info.totalLines} 行 · {info.totalChars.toLocaleString('zh-CN')} 字</small>
            {/if}
          </header>
          <pre class="auth-preview-body">{isOpen ? info.normalized : info.clippedText}</pre>
          {#if info.clipped && !isOpen}
            <p class="auth-preview-foot">仅显示开头部分，共 {info.totalLines} 行 · {info.totalChars.toLocaleString('zh-CN')} 字</p>
          {/if}
        </section>
      {/each}

      {#if view.impact}
        <div class="auth-impact" role="note">
          <Icon name="alert" size={15} />
          <span>{view.impact}</span>
        </div>
      {/if}

      {#if view.rows.length > 0}
        <div class="auth-extra" aria-label="更多操作详情">
          {#each view.rows as row (row.key)}
            <div class="auth-row" data-auth-key={row.key}>
              <span class="auth-key">{row.label}</span>
              {#if row.mono}
                <pre class="auth-val is-mono">{row.value}</pre>
              {:else}
                <pre class="auth-val">{row.value}</pre>
              {/if}
            </div>
          {/each}
        </div>
      {/if}

      {#if view.note}<p class="auth-note">{view.note}</p>{/if}

      <p id="ice-auth-desc" class="auth-hint">{view.scopeHint}</p>

      <footer class="auth-actions">
        <div class="auth-reject">
          <button type="button" class="auth-btn is-ghost" disabled={busy} onclick={deny}>
            <Icon name="close" size={14} />拒绝
          </button>
          <kbd class="auth-kbd" aria-hidden="true">Esc</kbd>
        </div>
        <div class="auth-allow">
          <button
            type="button"
            class="auth-btn is-secondary"
            disabled={busy}
            title="只执行当前这一步"
            onclick={() => decide({ approved: true, scope: 'once' })}
          >
            <Icon name="check" size={14} />允许本次
          </button>
          <button
            type="button"
            class="auth-btn is-primary"
            disabled={busy}
            title="本次对话中，同类操作不再逐次询问"
            onclick={() => decide({ approved: true, scope: 'session' })}
          >
            <Icon name="clock" size={14} />允许本次会话
          </button>
        </div>
      </footer>
    {/if}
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
    background: var(--backdrop, rgba(11, 28, 54, 0.48));
    backdrop-filter: blur(4px);
    -webkit-backdrop-filter: blur(4px);
    pointer-events: auto;
  }
  .ice-auth-card {
    position: relative;
    width: min(500px, 100%);
    max-height: min(680px, calc(100dvh - 32px));
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 20px;
    border-radius: 20px;
    border: 1px solid var(--glass-edge, var(--rule, rgba(19, 57, 106, 0.14)));
    background: var(--card, #f9fbfe);
    color: var(--ink, #1b2230);
    box-shadow: 0 24px 60px -20px rgba(11, 28, 54, 0.48), 0 4px 14px rgba(11, 28, 54, 0.12);
    overflow-y: auto;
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
    gap: 10px;
    border-radius: 14px;
    border-color: var(--rule, rgba(19, 57, 106, 0.08));
    background: var(--paper-2, #f7f8f7);
    box-shadow: none;
  }
  .auth-head {
    display: flex;
    align-items: flex-start;
    gap: 11px;
  }
  .auth-format-reco {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 10px 12px;
    border-radius: 12px;
    background: var(--primary-wash, #e6f0fe);
  }
  .auth-format-reco-label {
    font-size: 11px;
    font-weight: 650;
    line-height: 1.4;
    color: var(--green-700, #1e57a8);
  }
  .auth-format-reco p {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2, #46556b);
  }
  .auth-format-reco strong {
    color: var(--ink, #1b2230);
    font-weight: 650;
  }
  .auth-format-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .auth-format-option {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    padding: 11px 12px;
    border-radius: 12px;
    border: 1px solid var(--rule, rgba(19, 57, 106, 0.14));
    background: var(--surface-subtle, #ffffff);
    color: var(--ink, #1b2230);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color var(--duration-fast, 180ms) ease,
      background-color var(--duration-fast, 180ms) ease;
  }
  .auth-format-option:hover:not(:disabled) {
    border-color: var(--green-700, #1e57a8);
  }
  .auth-format-option.is-recommended {
    border-color: var(--green-700, #1e57a8);
    background: color-mix(in srgb, var(--primary-wash, #e6f0fe) 55%, var(--surface-subtle, #ffffff));
  }
  .auth-format-option:focus-visible {
    outline: 2px solid var(--green-700, #1e57a8);
    outline-offset: 1px;
  }
  .auth-format-option:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .auth-format-main {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .auth-format-title {
    font-size: 13.5px;
    font-weight: 650;
    line-height: 1.45;
  }
  .auth-format-title small {
    font-size: 12px;
    font-weight: 500;
    color: var(--ink-3, #6a7a90);
  }
  .auth-format-desc {
    font-size: 12px;
    line-height: 1.5;
    color: var(--ink-2, #46556b);
  }
  .auth-format-badge {
    flex: none;
    padding: 2px 9px;
    border-radius: 999px;
    background: var(--btn-bg, #13396a);
    color: var(--btn-fg, #ffffff);
    font-size: 11px;
    font-weight: 650;
    line-height: 1.65;
    white-space: nowrap;
  }
  .is-embedded .auth-format-option {
    padding: 9px 10px;
  }
  .auth-mark {
    flex: none;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--primary-wash, #e6f0fe);
    color: var(--green-700, #1e57a8);
  }
  .auth-mark.is-danger {
    background: var(--danger-wash, #fbecea);
    color: var(--danger, #c0392b);
  }
  .auth-head-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .auth-head-text strong {
    font-size: 15.5px;
    font-weight: 700;
    line-height: 1.4;
    letter-spacing: -0.01em;
    overflow-wrap: anywhere;
  }
  .auth-sub {
    font-size: 12px;
    line-height: 1.45;
    color: var(--ink-3, #6a7a90);
    overflow-wrap: anywhere;
  }
  .auth-badge {
    flex: none;
    margin-top: 1px;
    padding: 2px 9px;
    border-radius: 999px;
    background: var(--primary-wash, #e6f0fe);
    color: var(--green-700, #1e57a8);
    font-size: 11px;
    font-weight: 650;
    line-height: 1.65;
    white-space: nowrap;
  }
  .auth-badge.is-danger {
    background: var(--danger-wash, #fbecea);
    color: var(--danger, #c0392b);
  }
  .auth-summary {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(116px, 1fr));
    gap: 8px;
  }
  .auth-cell {
    min-width: 0;
    padding: 9px 11px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--ink, #1b2230) 5%, transparent);
  }
  .auth-cell span {
    display: block;
    font-size: 11px;
    line-height: 1.4;
    color: var(--ink-3, #6a7a90);
  }
  .auth-cell strong {
    display: block;
    margin-top: 2px;
    font-size: 13px;
    font-weight: 600;
    line-height: 1.45;
    color: var(--ink, #1b2230);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .auth-diff {
    padding: 9px 11px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--ink, #1b2230) 5%, transparent);
  }
  .auth-diff-label {
    display: block;
    font-size: 11px;
    line-height: 1.4;
    color: var(--ink-3, #6a7a90);
  }
  .auth-diff p {
    margin: 2px 0 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2, #46556b);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .auth-preview {
    border-radius: 12px;
    background: color-mix(in srgb, var(--ink, #1b2230) 5%, transparent);
    overflow: hidden;
  }
  .auth-preview-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 12px 4px;
  }
  .auth-preview-head > span {
    font-size: 12px;
    font-weight: 650;
    color: var(--ink-2, #46556b);
  }
  .auth-preview-head small {
    font-size: 11px;
    color: var(--ink-3, #6a7a90);
    white-space: nowrap;
  }
  .auth-preview-toggle {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--accent, #2b7fff);
    font: inherit;
    font-size: 11.5px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }
  .auth-preview-toggle:focus-visible {
    outline: 2px solid var(--green-700, #1e57a8);
    outline-offset: 2px;
    border-radius: 4px;
  }
  .auth-preview-body {
    margin: 0;
    padding: 4px 12px 12px;
    font-family: var(--font-mono, 'JetBrains Mono', Consolas, ui-monospace, monospace);
    font-size: 12px;
    line-height: 1.68;
    color: var(--ink-2, #46556b);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .auth-preview-foot {
    margin: 0;
    padding: 0 12px 10px;
    font-size: 11px;
    line-height: 1.45;
    color: var(--ink-3, #6a7a90);
  }
  .auth-impact {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    padding: 9px 11px;
    border-radius: 12px;
    background: var(--danger-wash, #fbecea);
    color: var(--danger, #c0392b);
    font-size: 12.5px;
    line-height: 1.55;
  }
  .auth-impact :global(svg) {
    flex: none;
    margin-top: 2px;
  }
  .auth-extra {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--ink, #1b2230) 4%, transparent);
    overflow: auto;
  }
  .auth-row {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .auth-key {
    font-size: 11px;
    font-weight: 650;
    color: var(--ink-3, #6a7a90);
    letter-spacing: 0.02em;
  }
  .auth-val {
    margin: 0;
    font-family: var(--font-sans, inherit);
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink, #1b2230);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    max-height: 150px;
    overflow: auto;
  }
  .auth-val.is-mono {
    padding: 6px 8px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--ink, #1b2230) 5%, transparent);
    font-family: var(--font-mono, 'JetBrains Mono', Consolas, ui-monospace, monospace);
    font-size: 11.5px;
  }
  .auth-note {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.55;
    color: var(--ink-3, #6a7a90);
  }
  .auth-hint {
    margin: 0;
    padding: 8px 11px;
    border-radius: 12px;
    background: var(--primary-wash, #e6f0fe);
    font-size: 11.5px;
    line-height: 1.55;
    color: var(--ink-2, #46556b);
  }
  .auth-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
  .auth-reject {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .auth-allow {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-left: auto;
  }
  .auth-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 36px;
    padding: 0 14px;
    border-radius: 12px;
    border: 1px solid transparent;
    font-family: inherit;
    font-size: 13.5px;
    font-weight: 600;
    line-height: 1.25;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color var(--duration-fast, 180ms) ease,
      border-color var(--duration-fast, 180ms) ease,
      color var(--duration-fast, 180ms) ease;
  }
  .auth-btn.is-ghost {
    padding: 0 10px;
    background: transparent;
    color: var(--ink-2, #46556b);
    font-weight: 500;
  }
  .auth-btn.is-ghost:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ink, #1b2230) 6%, transparent);
    color: var(--ink, #1b2230);
  }
  .auth-btn.is-secondary {
    background: var(--surface-subtle, #ffffff);
    border-color: var(--rule-strong, rgba(19, 57, 106, 0.14));
    color: var(--ink, #1b2230);
    box-shadow: 0 1px 2px rgba(19, 57, 106, 0.05);
  }
  .auth-btn.is-secondary:hover:not(:disabled) {
    border-color: var(--green-700, #1e57a8);
  }
  .auth-btn.is-primary {
    background: var(--btn-bg, #13396a);
    border-color: transparent;
    color: var(--btn-fg, #ffffff);
  }
  .auth-btn.is-primary:hover:not(:disabled) {
    background: var(--btn-hover-bg, #1b4d8e);
  }
  .auth-btn:focus-visible {
    outline: 2px solid var(--green-700, #1e57a8);
    outline-offset: 1px;
  }
  .auth-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .auth-kbd {
    padding: 1px 5px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--ink, #1b2230) 6%, transparent);
    color: var(--ink-3, #6a7a90);
    font-family: inherit;
    font-size: 10.5px;
    line-height: 1.5;
  }
  .is-embedded .auth-head-text strong {
    font-size: 14px;
  }
  .is-embedded .auth-btn {
    height: 34px;
    padding: 0 12px;
    font-size: 13px;
  }
  .is-embedded .auth-btn.is-ghost {
    padding: 0 9px;
  }
  @media (prefers-reduced-motion: reduce) {
    .auth-btn,
    .auth-format-option {
      transition: none;
    }
  }
</style>
