<script lang="ts">
  // Placeholder shell. Antigravity owns this file and replaces it with the real app.
  import { ensureSampleArticle, listArticles, type ArticleSummary } from './lib';

  let articles = $state<ArticleSummary[]>([]);

  $effect(() => {
    ensureSampleArticle().then(listArticles).then((a) => (articles = a));
  });
</script>

<main>
  <h1>Learning OS</h1>
  <p>界面待实现。核心层桩已就绪，书架里有 {articles.length} 篇文章。</p>
</main>
