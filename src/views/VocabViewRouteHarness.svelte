<script lang="ts">
  import { untrack } from 'svelte';
  import VocabView from './VocabView.svelte';

  interface Props {
    initialTab?: 'learn' | 'words' | 'books' | 'cards';
    onOpenArticle: (id: string, page?: number) => void;
    onGoLibrary: () => void;
    onReviewed: () => void;
  }

  let { initialTab, onOpenArticle, onGoLibrary, onReviewed }: Props = $props();
  let currentTab = $state(untrack(() => initialTab));
  let lastTab: 'learn' | 'words' | 'books' | null = $state(null);

  export function setRouteTab(next: 'learn' | 'words' | 'books' | 'cards') {
    currentTab = next;
  }

  export function lastTabChange() {
    return lastTab;
  }

  function handleTabChange(next: 'learn' | 'words' | 'books') {
    lastTab = next;
    currentTab = next;
  }
</script>

<VocabView tab={currentTab} {onOpenArticle} {onGoLibrary} {onReviewed} onTabChange={handleTabChange} />
