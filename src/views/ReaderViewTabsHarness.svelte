<script lang="ts">
  import type { Writable } from 'svelte/store';
  import ReaderView from './ReaderView.svelte';

  interface Props {
    articleId: Writable<string>;
  }

  let { articleId }: Props = $props();
</script>

<ReaderView articleId={$articleId} onBack={() => {}} onGoSettings={() => {}} />
