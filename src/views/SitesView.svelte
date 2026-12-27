<script lang="ts">
  import DiscoverPane from '../components/reading/DiscoverPane.svelte';
</script>


<div class="page">
  <DiscoverPane standalone={true} />
</div>

<style>
  .page {
    position: relative;
    z-index: 1;
    max-width: var(--content-max);
    width: 100%;
    margin: 0 auto;
    padding: var(--page-top-pad, 24px) var(--page-gutter) 72px;
  }
</style>
