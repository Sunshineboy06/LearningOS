<script lang="ts">
  import { untrack } from 'svelte';
  import ReadingHomeView from './ReadingHomeView.svelte';

  type Tab = 'daily' | 'shelf' | 'discover' | 'import';

  interface Props {
    initialTab?: Tab;
    onOpenArticle: (id: string, page?: number) => void;
    onTabChange?: (tab: Tab) => void;
    onNavigate?: (hash: string) => void;
  }

  let { initialTab, onOpenArticle, onTabChange, onNavigate }: Props = $props();
  let currentTab = $state<Tab | undefined>(untrack(() => initialTab));

  export function setInitialTab(next: Tab | undefined) {
    currentTab = next;
  }
</script>

<ReadingHomeView
  initialTab={currentTab}
  {onOpenArticle}
  {onTabChange}
  {onNavigate}
/>
