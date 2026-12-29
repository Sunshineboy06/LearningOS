<script lang="ts">
  import { getArticle } from '../../../lib';
  import { getMaterialBlob } from '../reader/mobileFileImporter';
  import { tokenizeReaderParagraph } from '../reader/MobileReaderShell.svelte';
  import MobilePdfCanvas from '../reader/MobilePdfCanvas.svelte';
  import MobileImageCanvas from '../reader/MobileImageCanvas.svelte';
  import type { LessonMaterial } from './MobileLessonWorkspace.svelte';

  interface WordAnchor {
    left: number;
    top: number;
    width: number;
    height: number;
  }

  let {
    material,
    onWordClick,
    selectedWord = null,
    selectedParagraph = null
  }: {
    material: LessonMaterial;
    onWordClick?: (
      word: string,
      context: string,
      paragraphIndex: number,
      anchor: WordAnchor
    ) => void;
    selectedWord?: string | null;
    selectedParagraph?: number | null;
  } = $props();

  async function load(id: string) {
    const file = await getMaterialBlob(id).catch(() => null);
    if (file?.kind === 'pdf' || file?.kind === 'image') return { file };
    const article = await getArticle(id);
    return { paragraphs: article?.blocks.map(b => b.text?.trim()).filter(Boolean) };
  }

  const content = $derived(load(material.id));

  function pickWord(
    event: MouseEvent,
    word: string,
    context: string,
    paragraphIndex: number
  ) {
    event.stopPropagation();
    if (!onWordClick) return;
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    onWordClick(word, context, paragraphIndex, {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height
    });
  }
</script>

<div class="lesson-preview" data-region="lesson-preview">
  {#await content}
    <p class="lesson-preview-state" role="status">正在打开本机资料…</p>
  {:then result}
    {#if result.file?.kind === 'pdf'}
      <MobilePdfCanvas articleId={material.id} blob={result.file.blob} title={material.title} />
    {:else if result.file?.kind === 'image'}
      <MobileImageCanvas articleId={material.id} blob={result.file.blob} title={material.title} />
    {:else if result.paragraphs?.length}
      <div class="lesson-preview-text">
        {#each result.paragraphs as text, index (index)}
          <p>
            {#if onWordClick}
              {#each tokenizeReaderParagraph(text) as token, tokenIndex (tokenIndex)}
                {#if token.isWord}
                  <button
                    type="button"
                    class="mlw-word"
                    class:space-before={token.before}
                    class:space-after={token.after}
                    class:is-selected={selectedParagraph === index &&
                      selectedWord?.toLowerCase() === token.text.toLowerCase()}
                    onclick={(event) => pickWord(event, token.text, text, index)}
                  >{token.text}</button>
                {:else}{token.text}{/if}
              {/each}
            {:else}{text}{/if}
          </p>
        {/each}
      </div>
    {:else}
      <p class="lesson-preview-state">暂无可预览的正文，请在资料库中查看原件。</p>
    {/if}
  {:catch}
    <p class="lesson-preview-state" role="status">本机资料暂时无法打开，可继续听课或切换资料。</p>
  {/await}
</div>

<style>
  .lesson-preview {
    flex: 1;
    position: relative;
    min-height: 200px;
    overflow: auto;
    border-radius: 0;
    background: transparent;
    overscroll-behavior: contain;
  }

  .lesson-preview-state {
    margin: 16px;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    line-height: 1.8;
    overflow-wrap: anywhere;
  }

  .lesson-preview-text {
    display: flex;
    flex-direction: column;
    gap: 24px;
    width: 100%;
    max-width: var(--m-measure-prose);
    margin-inline: auto;
    padding: 16px 24px 32px;
    box-sizing: border-box;
  }

  .lesson-preview-text p {
    margin: 0;
    color: var(--m-ink);
    font-family: var(--m-font-serif);
    font-size: var(--m-type-title);
    line-height: 1.82;
    letter-spacing: 0.012em;
    overflow-wrap: anywhere;
  }

  .mlw-word {
    display: inline;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: transparent;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    line-height: inherit;
    cursor: pointer;
    transition: background-color 160ms ease, color 160ms ease;
  }

  .mlw-word.space-before {
    padding-inline-start: 0.25em;
  }

  .mlw-word.space-after {
    padding-inline-end: 0.25em;
  }

  .mlw-word.is-selected,
  .mlw-word:focus-visible {
    background: var(--m-accent-wash);
    color: var(--m-primary);
    outline: none;
  }
</style>
