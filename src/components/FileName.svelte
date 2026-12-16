<script lang="ts">
  import { splitFileName } from './fileName';

  interface Props {
    name: string;
    title?: string;
    className?: string;
  }

  let { name, title, className = '' }: Props = $props();
  let parts = $derived(splitFileName(name));
</script>

<span class="file-name {className}" title={title ?? name}>
  <span class="file-name-base">{parts.base}</span>{#if parts.ext}<span class="file-name-ext">{parts.ext}</span>{/if}
</span>

<style>
  .file-name {
    display: inline-flex;
    align-items: baseline;
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    vertical-align: bottom;
  }

  .file-name-base {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .file-name-ext {
    flex-shrink: 0;
    white-space: nowrap;
  }
</style>
