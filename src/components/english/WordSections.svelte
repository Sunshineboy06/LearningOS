<script lang="ts">
  let { active, select }: {
    active: 'learn' | 'books' | 'saved';
    select?: (tab: 'learn' | 'books') => void;
  } = $props();
  function follow(event: MouseEvent, tab: 'learn' | 'books') {
    if (!select || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    select(tab);
  }
</script>

<nav class="chapter-nav" aria-label="词汇学习" data-tour="vocab-tabs">
  <a class="word-section" href="#/review" aria-current={active === 'learn' ? 'page' : undefined} onclick={e => follow(e,'learn')}>今日背词</a>
  <a class="word-section" href="#/words" aria-current={active === 'saved' ? 'page' : undefined}>生词本</a>
  <a class="word-section" href="#/review?tab=books" aria-current={active === 'books' ? 'page' : undefined} onclick={e => follow(e,'books')}>我的词书</a>
</nav>
<style>
  nav { margin-bottom: 18px; }
</style>
