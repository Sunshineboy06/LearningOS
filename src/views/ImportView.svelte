<script lang="ts">
  import Icon from '../components/Icon.svelte';
  import { listenForBookmarklet } from '../lib';

  interface Props {
    onOpenArticle: (id: string) => void;
    onGoLibrary: () => void;
    onGoSettings: () => void;
  }

  let { onOpenArticle, onGoLibrary, onGoSettings }: Props = $props();

  let status = $state<'waiting' | 'error' | 'timeout'>('waiting');
  let errorMessage = $state('');

  $effect(() => {
    status = 'waiting';
    errorMessage = '';

    const timer = setTimeout(() => {
      if (status === 'waiting') {
        status = 'timeout';
      }
    }, 20_000);

    const unsub = listenForBookmarklet(
      (article) => {
        clearTimeout(timer);
        onOpenArticle(article.id);
      },
      (err) => {
        clearTimeout(timer);
        status = 'error';
        errorMessage = err.message || '网页导入失败，请重试。';
      }
    );

    return () => {
      clearTimeout(timer);
      unsub();
    };
  });
</script>

<div class="page">
  <div class="tile-card import-box" data-tour="import-box">
    {#if status === 'waiting'}
      <div class="waiting-row">
        <span class="spinner" aria-hidden="true"></span>
        <h1 class="title">正在接收文章…</h1>
      </div>
      <p class="desc">请保持原网页标签页打开，几秒内会自动提取正文并进入阅读。</p>
    {:else if status === 'error'}
      <h1 class="title">导入未能完成</h1>
      <p class="alert alert-error" role="alert">{errorMessage}</p>
      <div class="actions">
        <button type="button" class="btn btn-primary" onclick={onGoLibrary}><Icon name="back" size={16} />返回书架</button>
      </div>
    {:else}
      <h1 class="title">尚未收到网页内容</h1>
      <p class="desc">
        这个页面需要通过浏览器书签栏的「导入 Learning OS」小书签来触发。如果你是直接打开了这个网址，请先到设置页把小书签拖到书签栏，再前往你想阅读的英文网页点击它。
      </p>
      <p class="desc">
        部分网站会限制脚本向外部窗口发送数据；如果多次超时，建议直接复制网页正文到书架粘贴导入。
      </p>
      <div class="actions">
        <button type="button" class="btn btn-primary" onclick={onGoSettings}><Icon name="bookmark" size={16} />去安装小书签</button>
        <button type="button" class="btn" onclick={onGoLibrary}><Icon name="back" size={16} />返回书架</button>
      </div>
    {/if}
  </div>
</div>

<style>
  .page {
    max-width: 580px;
    width: 100%;
    margin: 0 auto;
    padding: 48px 24px 72px;
  }

  .import-box {
    padding: 30px 26px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .waiting-row {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: 600;
    color: var(--ink);
  }

  .desc {
    margin: 0;
    font-size: 14px;
    line-height: 1.68;
    color: var(--ink-2);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 6px;
  }

  .spinner {
    width: 18px;
    height: 18px;
    border: 2px solid var(--rule-strong);
    border-top-color: var(--green-700);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
    flex-shrink: 0;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (max-width: 719px) {
    .page {
      padding: 28px 16px 40px;
    }

    .import-box {
      padding: 24px 18px;
    }
  }
</style>
