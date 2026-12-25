<script lang="ts">
  import { renderStaticFigurePanels, type StaticFigureKind } from '../../lib';

  interface Props {
    kind: StaticFigureKind;
    raw: string;
  }
  let { kind, raw }: Props = $props();

  const result = $derived(renderStaticFigurePanels(kind, raw));

  function svgDataUri(svg: string): string {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }
</script>

{#if result.ok}
  <figure class="lo-figure" class:lo-figure-diagram={kind === 'diagram'} class:lo-figure-scene3d={kind === 'scene3d'} data-lo-static-figure={kind}>
    <div class="lo-figure-grid" class:is-multi={result.data.panels.length > 1} class:is-scene3d={kind === 'scene3d'}>
      {#each result.data.panels as panel, index (index)}
        <div class="lo-figure-panel">
          <img src={svgDataUri(panel.svg)} alt={result.data.title ? `${result.data.title}${panel.label ? ` · ${panel.label}` : ''}` : '教学图'} loading="lazy" decoding="async" />
          {#if panel.label}
            <div class="lo-figure-step">{panel.label}</div>
          {/if}
        </div>
      {/each}
    </div>
    {#if result.data.title || result.data.caption}
      <figcaption>
        {#if result.data.title}<strong>{result.data.title}</strong>{/if}
        {#if result.data.title && result.data.caption} · {/if}
        {#if result.data.caption}{result.data.caption}{/if}
      </figcaption>
    {/if}
  </figure>
{:else}
  <div class="lo-figure-error" role="note">
    图形数据无效：{result.error}
  </div>
{/if}

<style>
  .lo-figure {
    margin: 1.1em 0;
    padding: 14px;
    border: 1px solid var(--border-subtle, var(--rule, #e4e7e2));
    border-radius: 12px;
    background: var(--surface-subtle, var(--card, #fff));
  }

  .lo-figure-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 12px;
    align-items: start;
  }

  .lo-figure-grid.is-multi {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .lo-figure-grid.is-scene3d .lo-figure-panel:first-child {
    grid-column: 1 / -1;
  }

  .lo-figure-panel {
    min-width: 0;
    background: #ffffff;
    border-radius: 8px;
    padding: 4px;
    border: 1px solid var(--border-subtle, rgba(127, 140, 160, 0.16));
  }

  .lo-figure-panel img {
    display: block;
    width: 100%;
    height: auto;
    border-radius: 6px;
  }

  .lo-figure-step {
    margin-top: 6px;
    text-align: center;
    font-size: 11.5px;
    color: var(--ink-2, #4b5563);
  }

  .lo-figure figcaption {
    margin-top: 9px;
    text-align: center;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--ink-2, #4b5563);
  }

  .lo-figure-error {
    margin: 1em 0;
    padding: 10px 12px;
    border: 1px dashed var(--danger, #b42318);
    border-radius: 8px;
    background: var(--danger-wash, #fff7f6);
    color: var(--danger, #9f2a1f);
    font-size: 12px;
  }

  @media (max-width: 560px) {
    .lo-figure-grid.is-multi {
      grid-template-columns: 1fr;
    }
  }
</style>