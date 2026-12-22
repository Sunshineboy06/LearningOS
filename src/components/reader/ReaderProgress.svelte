<script lang="ts">
  import { ScrollProgress } from '../motion';

  interface Props {
    value: number;
    height?: number;
    label?: string;
  }

  let { value, height = 3, label = '阅读进度' }: Props = $props();
</script>

<ScrollProgress {value} {height} {label} class="reader-progress-bar" />

<style>
  /* Sits just under the desktop titlebar, above the floating reader capsules. */
  :global(.motion-scroll-progress.reader-progress-bar) {
    top: var(--titlebar-h, 0px);
    z-index: 21;
  }

  :global(.reader-progress-bar .motion-scroll-bar) {
    background: linear-gradient(
      90deg,
      color-mix(in srgb, var(--green-700) 50%, transparent),
      var(--green-700)
    );
    opacity: 0.82;
  }
</style>
