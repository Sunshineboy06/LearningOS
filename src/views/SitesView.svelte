<script lang="ts">
  import FloatingWordsBackdrop from '../components/english/FloatingWordsBackdrop.svelte';
  import DiscoverPane from '../components/reading/DiscoverPane.svelte';
</script>

<FloatingWordsBackdrop />

<div class="page">
  <DiscoverPane standalone={true} />
</div>

<style>
  .page {
    position: relative;
    z-index: 1;
    max-width: var(--content-max, 1440px);
    width: 100%;
    margin: 0 auto;
    padding: var(--page-top-pad, 24px) var(--page-gutter) 72px;
  }
</style>
