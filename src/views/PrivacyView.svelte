<script lang="ts">
  import Icon from '../components/Icon.svelte';

  interface Props {
    onBack: () => void;
  }

  let { onBack }: Props = $props();
</script>

<div class="privacy-column">
  <div class="privacy-topbar">
    <button type="button" class="btn btn-ghost back-btn" onclick={onBack}>
      <Icon name="back" size={16} />
      <span>返回</span>
    </button>
  </div>

  <article class="privacy-paper" aria-labelledby="privacy-title">
    <header class="privacy-header">
      <h1 id="privacy-title" class="privacy-title">Learning OS 隐私说明</h1>
      <p class="privacy-updated">最后更新：2026 年 11 月</p>
    </header>

    <div class="privacy-body">
      <p>
        Learning OS 是一个英语阅读工具。不注册也能完整使用，所有数据只保存在你自己的浏览器里。注册账号只是为了在多台设备之间同步学习进度。
      </p>

      <h2>我们收集什么</h2>
      <p>注册并登录后，服务器只保存：</p>
      <ul>
        <li>你的用户名，以及经过加密处理的密码（我们无法看到你的原始密码）；</li>
        <li>生词本：收藏的单词、你遇到它时的原句和文章标题、复习进度；</li>
        <li>每天的阅读字数和每日阅读目标；</li>
        <li>登录记录：登录时间，用于保持登录状态和防止恶意尝试。</li>
      </ul>
      <p>
        我们<strong>不收集</strong>手机号、邮箱、真实姓名，也不收集你导入的文章正文、PDF 文件和 AI 密钥，这些始终只在你的设备上。
      </p>

      <h2>数据存在哪里</h2>
      <p>同步数据保存在位于中国大陆的服务器上，每天加密备份一次，备份保留 30 天。</p>

      <h2>AI 功能</h2>
      <p>
        AI 释义和翻译使用你自己填写的 AI 服务和密钥。密钥只保存在你的浏览器里。部分 AI 服务不允许浏览器直接访问，这时请求会经过我们的服务器转发：服务器只做转发，不保存请求内容，也不记录你的密钥。
      </p>

      <h2>你的权利</h2>
      <ul>
        <li>随时在「设置 → 账号与同步」修改密码、退出登录；</li>
        <li>随时注销账号：服务器上的账号和全部同步数据会立即删除，30 天后也会从备份中消失；你设备上的本地数据不受影响；</li>
        <li>忘记密码时，可以联系我们核实后重置。</li>
      </ul>

      <h2>联系我们</h2>
      <p>
        对本说明或你的数据有任何疑问，请通过官网
        <a href="https://learningos2026.xyz" target="_blank" rel="noopener noreferrer">learningos2026.xyz</a>
        上的联系方式与我们联系。
      </p>
    </div>
  </article>
</div>

<style>
  .privacy-column {
    max-width: var(--content-document);
    width: 100%;
    margin: 0 auto;
    padding: 20px 24px 72px;
  }

  .privacy-topbar {
    display: flex;
    align-items: center;
    margin-bottom: 14px;
  }

  .back-btn {
    padding-left: 8px;
    padding-right: 12px;
  }

  .privacy-paper {
    background: var(--card);
    border: 1px solid var(--rule);
    border-radius: 8px;
    padding: 42px 54px;
    box-shadow: var(--page-shadow);
    position: relative;
  }

  .privacy-paper::before {
    content: '';
    position: absolute;
    inset: 10px;
    border: 1px solid var(--page-frame);
    border-radius: 4px;
    pointer-events: none;
  }

  .privacy-header {
    margin-bottom: 26px;
    padding-bottom: 18px;
    border-bottom: 1px solid var(--rule);
  }

  .privacy-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: clamp(24px, 3.5vw, 31px);
    font-weight: 600;
    line-height: 1.25;
    letter-spacing: -0.015em;
    color: var(--ink);
  }

  .privacy-updated {
    margin: 8px 0 0;
    font-size: 13.5px;
    color: var(--ink-3);
  }

  .privacy-body {
    max-width: 66ch;
    font-size: 16.5px;
    line-height: 1.85;
    color: var(--ink);
  }

  .privacy-body p {
    margin: 0 0 1.05em;
  }

  .privacy-body p:last-child {
    margin-bottom: 0;
  }

  .privacy-body h2 {
    margin: 1.65em 0 0.6em;
    font-family: var(--font-display);
    font-size: 1.25em;
    font-weight: 600;
    line-height: 1.35;
    color: var(--green-800);
  }

  .privacy-body ul {
    margin: 0 0 1.15em;
    padding-left: 1.4em;
    display: flex;
    flex-direction: column;
    gap: 0.45em;
  }

  .privacy-body li::marker {
    color: var(--brass);
  }

  .privacy-body strong {
    font-weight: 600;
    color: var(--ink);
  }

  .privacy-body a {
    color: var(--green-700);
    text-decoration: underline;
    text-decoration-color: var(--accent);
    text-underline-offset: 3px;
  }

  @media (max-width: 719px) {
    .privacy-column {
      padding: 14px 12px 36px;
    }

    .privacy-paper {
      padding: 26px 20px;
    }

    .privacy-paper::before {
      inset: 6px;
    }

    .privacy-body {
      font-size: 15.5px;
      line-height: 1.8;
    }
  }
</style>
