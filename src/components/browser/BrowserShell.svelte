<script lang="ts">
  import StudyBrowserSurface from './StudyBrowserSurface.svelte';
</script>

<main class="browser-shell">
  <StudyBrowserSurface surface="window" />
</main>

<style>
  :global(html),
  :global(body),
  :global(#app) {
    height: 100%;
    margin: 0;
  }

  .browser-shell {
    height: 100dvh;
    background: var(--paper);
  }
</style>
