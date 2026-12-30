<script lang="ts">
  import SegmentedTabs from '../motion/SegmentedTabs.svelte';

  let { active, select }: {
    active: 'learn' | 'books' | 'saved';
    select?: (tab: 'learn' | 'books') => void;
  } = $props();

  const items = [
    { key: 'learn', label: '今日背词', href: '#/review' },
    { key: 'saved', label: '生词本', href: '#/words' },
    { key: 'books', label: '我的词书', href: '#/review?tab=books' }
  ];

  function follow(item: { key: string }, event: MouseEvent) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (item.key !== 'learn' && item.key !== 'books') return;
    if (!select) return;
    event.preventDefault();
    select(item.key);
  }
</script>

<div class="word-sections-wrap">
  <SegmentedTabs
    {items}
    value={active}
    ariaLabel="词汇学习"
    role="navigation"
    dataTour="vocab-tabs"
    class="chapter-nav"
    itemClass="word-section"
    onItemClick={(item, event) => follow(item, event)}
  />
</div>
<style>
  .word-sections-wrap { margin-bottom: 18px; --motion-seg-gap: 8px; }
</style>
