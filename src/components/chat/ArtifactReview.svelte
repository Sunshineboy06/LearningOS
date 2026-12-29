<script lang="ts">
  import {
    analyzeArtifactOutput,
    artifactContinuePrompt,
    artifactWorkspacePaths,
    readIceWorkspaceFile,
    type ArtifactFileRef,
    type ArtifactReview,
    type IceToolStep
  } from '../../lib';
  import Icon from '../Icon.svelte';

  interface Props {
    request: string;
    reply: string;
    steps?: readonly IceToolStep[];
    model?: string;
    /** True while a turn is streaming; disables 继续补全. */
    busy?: boolean;
    /** True when the turn failed or stopped early; suppresses false artifact acceptance on error text. */
    failed?: boolean;
    onContinue?: (prompt: string) => void;
    /** Opens a workspace file preview when the host panel supports it. */
    onOpenFile?: (path: string) => void;
    class?: string;
  }

  let {
    request,
    reply,
    steps = [],
    model = '',
    busy = false,
    failed = false,
    onContinue,
    onOpenFile,
    class: className = ''
  }: Props = $props();

  let workspaceTexts = $state<Record<string, string>>({});
  let loadToken = 0;

  function workspacePathsOf(list: readonly IceToolStep[] | undefined): string[] {
    try {
      return typeof artifactWorkspacePaths === 'function' ? artifactWorkspacePaths(list) : [];
    } catch {
      return [];
    }
  }

  async function readWorkspaceText(path: string): Promise<string | null> {
    try {
      if (typeof readIceWorkspaceFile !== 'function') return null;
      const text = await readIceWorkspaceFile(path);
      return typeof text === 'string' ? text : null;
    } catch {
      return null;
    }
  }

  $effect(() => {
    const paths = workspacePathsOf(steps);
    const token = ++loadToken;
    if (paths.length === 0) {
      workspaceTexts = {};
      return;
    }
    void (async () => {
      const next: Record<string, string> = {};
      for (const path of paths) {
        const text = await readWorkspaceText(path);
        if (text !== null) next[path] = text;
      }
      if (token === loadToken) workspaceTexts = next;
    })();
    return () => {
      loadToken += 1;
    };
  });

  let review = $derived.by((): ArtifactReview | null => {
    try {
      if (typeof analyzeArtifactOutput !== 'function') return null;
      return analyzeArtifactOutput({ request, reply, steps, fileTexts: workspaceTexts, model });
    } catch {
      return null;
    }
  });

  let hasFiles = $derived(Boolean(review && review.files.length > 0));
  let showAcceptance = $derived(Boolean(review && review.required && !failed));
  let visible = $derived(
    Boolean(review && (showAcceptance || hasFiles) && (reply.trim().length > 0 || review.files.length > 0))
  );

  let summary = $derived.by(() => {
    if (!review) return '';
    return [
      `${review.chars} 字`,
      `${review.sections} 章`,
      `${review.questions} 题`,
      review.hasAnswers ? '含答案/解析' : '未检测到答案'
    ].join(' · ');
  });

  let detailTitle = $derived.by(() => {
    if (!review) return '';
    return `正文 ${review.replyChars} 字 + 文件 ${review.fileChars} 字（去重后 ${review.chars} 字，其中中文 ${review.chineseChars} 字）`;
  });

  function fileLabel(file: ArtifactFileRef): string {
    if (file.kind === 'pdf') return `PDF · ${file.label}`;
    if (file.kind === 'article') return `资料 · ${file.label}`;
    if (file.kind === 'note') return `笔记 · ${file.label}`;
    return `文件 · ${file.path || file.label}`;
  }

  function fileIcon(file: ArtifactFileRef): 'folder' | 'library' | 'note' {
    if (file.kind === 'file') return 'folder';
    if (file.kind === 'note') return 'note';
    return 'library';
  }

  function fileTitle(file: ArtifactFileRef): string {
    return file.path || file.url || file.label;
  }

  function fileKey(file: ArtifactFileRef, index: number): string {
    return `${file.kind}:${file.path ?? file.url ?? file.id ?? file.label}:${index}`;
  }

  function continueFill() {
    if (busy || !review || !onContinue) return;
    try {
      if (typeof artifactContinuePrompt === 'function') {
        onContinue(artifactContinuePrompt(review));
        return;
      }
    } catch {
      // Keep the built-in prompt when the optional helper is unavailable in an isolated test.
    }
    const fallback = '请对照覆盖清单检查并继续补全这份资料：逐项核对并补齐缺章、缺题、答案和解析；在现有文件上追加或更新，保持已有文件和内容不丢失；写完后报告补齐了哪些章节和题目，以及文件或 PDF 入口。';
    onContinue(review.missingHints.length ? `${fallback}\n当前验收：${review.missingHints.join('、')}。` : fallback);
  }
</script>

{#if visible && review}
  <section
    class="artifact-review {className}"
    class:is-files-only={!showAcceptance}
    data-artifact-review
    data-generated-files={showAcceptance ? undefined : ''}
    aria-label={showAcceptance ? '产出验收' : '已生成文件'}
  >
    <div class="ar-main">
      <div class="ar-head">
        <strong class="ar-title">{showAcceptance ? '产出验收' : '已生成文件'}</strong>
        {#if showAcceptance}
          <span class="ar-summary" data-artifact-summary title={detailTitle}>{summary}</span>
          {#if review.missingHints.length}
            <span class="ar-missing" data-artifact-missing>{review.missingHints.join(' · ')}</span>
          {/if}
        {:else}
          <span class="ar-hint">已自动放入阅读书架，点击即可阅读，或按需保存到本地</span>
        {/if}
      </div>
      {#if review.files.length}
        <div class="ar-files" aria-label="产出文件">
          {#each review.files as file, index (fileKey(file, index))}
            {#if file.url}
              <a class="ar-chip is-link" href={file.url} title={fileTitle(file)}>
                <Icon name={fileIcon(file)} size={11} />{fileLabel(file)}
              </a>
              {#if file.path && onOpenFile}
                <button
                  type="button"
                  class="ar-chip is-link is-secondary-action"
                  title={`预览或保存到本地：${file.path}`}
                  onclick={() => {
                    if (file.path) onOpenFile?.(file.path);
                  }}
                >预览 / 另存</button>
              {/if}
            {:else if file.path && onOpenFile}
              <button
                type="button"
                class="ar-chip is-link"
                title={fileTitle(file)}
                onclick={() => {
                  if (file.path) onOpenFile?.(file.path);
                }}
              >
                <Icon name={fileIcon(file)} size={11} />{fileLabel(file)}
              </button>
            {:else}
              <span class="ar-chip" title={fileTitle(file)}>
                <Icon name={fileIcon(file)} size={11} />{fileLabel(file)}
              </span>
            {/if}
          {/each}
        </div>
      {/if}
      {#if showAcceptance && review.flashModel}
        <p class="ar-flash" data-artifact-flash>长资料建议切换到更强的模型</p>
      {/if}
    </div>
    {#if showAcceptance}
      <button
        type="button"
        class="ar-continue"
        data-artifact-continue
        disabled={busy || !onContinue}
        onclick={continueFill}
      >继续补全</button>
    {/if}
  </section>
{/if}

<style>
  .artifact-review {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 6px 10px;
    flex-wrap: wrap;
    margin-top: 7px;
    padding: 7px 9px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper-2);
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-2);
    min-width: 0;
  }

  .ar-main {
    flex: 1 1 180px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .ar-head {
    display: flex;
    align-items: baseline;
    gap: 4px 8px;
    flex-wrap: wrap;
    min-width: 0;
  }

  .ar-title {
    flex: none;
    font-size: 11px;
    font-weight: 700;
    color: var(--green-800, var(--green-700));
  }

  .ar-hint {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--ink-3);
  }

  .artifact-review.is-files-only {
    align-items: center;
    border-color: color-mix(in srgb, var(--green-700) 24%, var(--rule));
    background: color-mix(in srgb, var(--green-700) 5%, var(--paper-2));
  }

  .artifact-review.is-files-only .ar-files {
    gap: 5px;
  }

  .artifact-review.is-files-only .ar-chip {
    padding: 2px 9px;
    font-size: 11.5px;
    font-weight: 600;
  }

  .ar-summary {
    min-width: 0;
    overflow-wrap: anywhere;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
  }

  .ar-missing {
    flex: none;
    padding: 0 6px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--warn, #b45309) 11%, var(--card));
    color: var(--warn, #b45309);
    font-size: 10.5px;
    font-weight: 650;
    white-space: nowrap;
  }

  .ar-files {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    min-width: 0;
  }

  .ar-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    max-width: 100%;
    padding: 1px 7px;
    border: 1px solid var(--rule);
    border-radius: 99px;
    background: var(--card);
    color: var(--ink-2);
    font: inherit;
    font-size: 10.5px;
    line-height: 1.55;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-decoration: none;
  }

  .ar-chip :global(svg) {
    flex: none;
  }

  .ar-chip.is-link {
    cursor: pointer;
    color: var(--green-800, var(--green-700));
    border-color: color-mix(in srgb, var(--green-700) 26%, var(--rule));
  }

  .ar-chip.is-link:hover {
    background: var(--green-wash);
  }

  .ar-flash {
    margin: 0;
    font-size: 10.5px;
    line-height: 1.45;
    color: var(--brass-ink, var(--warn, #7a4e08));
  }

  .ar-continue {
    flex: none;
    align-self: center;
    padding: 3px 9px;
    border-radius: 8px;
    border: 1px solid color-mix(in srgb, var(--green-700) 30%, var(--rule));
    background: var(--card);
    color: var(--green-800, var(--green-700));
    font: inherit;
    font-size: 11px;
    font-weight: 650;
    white-space: nowrap;
    cursor: pointer;
  }

  .ar-continue:hover:not(:disabled) {
    background: var(--green-wash);
  }

  .ar-continue:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
