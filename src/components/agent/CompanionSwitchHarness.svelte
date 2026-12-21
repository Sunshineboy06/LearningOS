<script lang="ts">
  // Test harness: switches the lesson target while a companion request is in flight.
  import { untrack } from 'svelte';
  import CompanionPanel from '../CompanionPanel.svelte';

  let { initialLesson = 'l1' }: { initialLesson?: string } = $props();
  let lesson = $state(untrack(() => initialLesson));

  export function switchTo(id: string) {
    lesson = id;
  }
</script>

<CompanionPanel
  title="AI 伴学"
  spaceId="sp1"
  lessonId={lesson}
  sessionTitle={`课程 · ${lesson}`}
  emptyHint="旧提示"
/>
