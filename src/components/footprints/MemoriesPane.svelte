<script lang="ts">
  // Memory center (footprints). Keeps the original props and capabilities (master switch,
  // create/edit/lock/delete/confirm, course scope + search) and adds Ice memory consolidation,
  // candidates, conflicts, archived memories and behavior/conversation data management.
  import MemoryCenter from '../memory/MemoryCenter.svelte';
  import { memoryCenterApi } from '../memory/api';

  interface Props {
    /** Opens a memory id coming from an AI answer ("参考了 N 条学习记忆"). */
    focusId?: string;
    spaceId?: string;
  }

  let { focusId, spaceId }: Props = $props();
</script>

<div data-tour="footprints-memory">
  <MemoryCenter api={memoryCenterApi} mode="footprints" {spaceId} {focusId} heading="记忆中心" />
</div>
