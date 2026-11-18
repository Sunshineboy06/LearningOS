<script lang="ts">
  import {
    AI_PRESETS,
    AiError,
    bookmarkletSource,
    getAiSettings,
    getVoiceId,
    listVoices,
    setAiSettings,
    setVoiceId,
    speakWord,
    testAiConnection,
    ttsSupported,
    type AiPreset,
    type VoiceInfo
  } from '../lib';
  import Icon from '../components/Icon.svelte';

  // AI settings form state
  const existingAi = getAiSettings();
  let baseUrl = $state(existingAi?.baseUrl ?? AI_PRESETS[0].baseUrl);
  let apiKey = $state(existingAi?.apiKey ?? '');
  let model = $state(existingAi?.model ?? AI_PRESETS[0].model);
  let showKey = $state(false);
  let aiNotice = $state<{ kind: 'success' | 'error'; text: string } | null>(null);
  let testing = $state(false);
  let testAbort: AbortController | null = null;

  // Voice settings state
  const hasTts = ttsSupported();
  let voices = $state<VoiceInfo[]>([]);
  let loadingVoices = $state(hasTts);
  let selectedVoiceId = $state(getVoiceId() ?? '');

  // Bookmarklet state
  let copied = $state(false);
  let bookmarkletHint = $state('');
  let appUrl = $derived(
    typeof window !== 'undefined' ? window.location.href.split('#')[0] : ''
  );
  let bookmarkletHref = $derived(appUrl ? bookmarkletSource(appUrl) : 'javascript:void(0)');

  $effect(() => {
    if (!hasTts) return;
    let cancelled = false;
    void listVoices().then((list) => {
      if (!cancelled) {
        voices = list;
        loadingVoices = false;
      }
    });
    return () => {
      cancelled = true;
      testAbort?.abort();
    };
  });

  function applyPreset(preset: AiPreset) {
    baseUrl = preset.baseUrl;
    model = preset.model;
    aiNotice = null;
  }

  function saveAi(e: SubmitEvent) {
    e.preventDefault();
    const cleanUrl = baseUrl.trim();
    const cleanKey = apiKey.trim();
    const cleanModel = model.trim();
    if (!cleanUrl || !cleanModel) {
      aiNotice = { kind: 'error', text: '请填写完整的接口地址和模型名称。' };
      return;
    }
    setAiSettings({ baseUrl: cleanUrl, apiKey: cleanKey, model: cleanModel });
    aiNotice = {
      kind: 'success',
      text: cleanKey ? 'AI 设置已保存到本地浏览器。' : '已保存，但 API Key 为空，查词时暂无法请求语境释义。'
    };
  }

  async function runAiTest() {
    if (testing) return;
    testAbort?.abort();
    const controller = new AbortController();
    testAbort = controller;
    testing = true;
    aiNotice = null;
    try {
      await testAiConnection(
        { baseUrl: baseUrl.trim(), apiKey: apiKey.trim(), model: model.trim() },
        controller.signal
      );
      if (testAbort === controller) {
        aiNotice = { kind: 'success', text: '连接测试成功，AI 语境释义已可用。' };
      }
    } catch (err) {
      if (err instanceof AiError && err.code === 'aborted') return;
      aiNotice = {
        kind: 'error',
        text: err instanceof Error ? err.message : '连接测试失败。'
      };
    } finally {
      if (testAbort === controller) {
        testing = false;
      }
    }
  }

  function clearAi() {
    testAbort?.abort();
    setAiSettings(null);
    apiKey = '';
    baseUrl = AI_PRESETS[0].baseUrl;
    model = AI_PRESETS[0].model;
    aiNotice = { kind: 'success', text: '已清除本机保存的 AI 设置。' };
  }

  function onVoiceChange(e: Event) {
    const val = (e.currentTarget as HTMLSelectElement).value;
    selectedVoiceId = val;
    setVoiceId(val || null);
  }

  async function copyBookmarklet() {
    try {
      await navigator.clipboard.writeText(bookmarkletHref);
      copied = true;
      setTimeout(() => (copied = false), 2200);
    } catch {
      bookmarkletHint = '无法自动写入剪贴板，请直接把上方按钮拖到书签栏。';
    }
  }
</script>

<div class="page">
  <header class="page-head">
    <h1 class="page-title">设置</h1>
    <p class="page-subtitle">配置语境 AI、英语朗读发音，以及网页一键导入小书签。</p>
  </header>

  <div class="sections">
    <!-- AI Section -->
    <section class="settings-card" aria-labelledby="ai-heading">
      <div class="section-head">
        <h2 id="ai-heading" class="section-title">语境释义 AI</h2>
        <p class="section-desc">
          配置 OpenAI 兼容接口后，点词卡片上会出现「看语境释义」，按当前句子解释词义。
        </p>
      </div>

      <div class="preset-row" role="group" aria-label="常用服务商预设">
        {#each AI_PRESETS as preset}
          <button
            type="button"
            class="preset-chip"
            class:is-active={baseUrl.trim() === preset.baseUrl && model.trim() === preset.model}
            onclick={() => applyPreset(preset)}
          >
            {preset.label}
          </button>
        {/each}
      </div>

      <form class="form-grid" onsubmit={saveAi}>
        <div class="field-group">
          <label class="field-label" for="ai-base-url">Base URL</label>
          <input
            id="ai-base-url"
            type="url"
            class="field-input"
            placeholder="https://api.deepseek.com/v1"
            bind:value={baseUrl}
          />
        </div>

        <div class="field-group">
          <label class="field-label" for="ai-api-key">API Key</label>
          <div class="password-wrap">
            <input
              id="ai-api-key"
              type={showKey ? 'text' : 'password'}
              class="field-input password-input"
              placeholder="sk-..."
              autocomplete="off"
              bind:value={apiKey}
            />
            <button
              type="button"
              class="icon-btn toggle-key-btn"
              aria-label={showKey ? '隐藏 API Key' : '显示 API Key'}
              onclick={() => (showKey = !showKey)}
            >
              <Icon name={showKey ? 'eye-off' : 'eye'} size={16} />
            </button>
          </div>
        </div>

        <div class="field-group">
          <label class="field-label" for="ai-model">Model</label>
          <input
            id="ai-model"
            type="text"
            class="field-input"
            placeholder="deepseek-chat"
            bind:value={model}
          />
        </div>

        <p class="privacy-note">
          API Key 仅保存在当前浏览器的本地存储中，请求直接从浏览器发往你配置的服务商，不经过任何第三方服务器。
        </p>

        <div class="form-actions">
          <button type="submit" class="btn btn-primary">保存</button>
          <button type="button" class="btn" disabled={testing} onclick={runAiTest}>
            {testing ? '正在测试…' : '测试连接'}
          </button>
          <button type="button" class="btn btn-ghost" onclick={clearAi}>清除</button>
        </div>

        {#if aiNotice}
          <div
            class="alert"
            class:alert-success={aiNotice.kind === 'success'}
            class:alert-error={aiNotice.kind === 'error'}
            role={aiNotice.kind === 'error' ? 'alert' : 'status'}
          >
            {aiNotice.text}
          </div>
        {/if}
      </form>
    </section>

    <!-- Voice Section -->
    <section class="settings-card" aria-labelledby="voice-heading">
      <div class="section-head">
        <h2 id="voice-heading" class="section-title">朗读语音</h2>
        <p class="section-desc">使用浏览器内置的英语语音引擎朗读单词和文章段落。</p>
      </div>

      {#if !hasTts}
        <p class="muted-note">当前浏览器不支持 Web Speech API 朗读。</p>
      {:else}
        <div class="voice-controls">
          <div class="voice-select-wrap">
            <label class="sr-only" for="voice-select">选择英语发音</label>
            <select
              id="voice-select"
              class="field-select"
              value={selectedVoiceId}
              disabled={loadingVoices}
              onchange={onVoiceChange}
            >
              <option value="">自动选择（优先自然英语语音）</option>
              {#each voices as v (v.id)}
                <option value={v.id}>
                  {v.name} ({v.lang}){v.natural ? ' · 自然语音' : ''}
                </option>
              {/each}
            </select>
          </div>
          <button
            type="button"
            class="btn"
            onclick={() => speakWord('Reading makes a full person.')}
          >
            <Icon name="volume" size={16} />
            <span>试听</span>
          </button>
        </div>
        {#if !loadingVoices && voices.length === 0}
          <p class="muted-note">暂未检测到可用的英语语音，请检查系统语音包设置。</p>
        {/if}
      {/if}
    </section>

    <!-- Bookmarklet Section -->
    <section class="settings-card" aria-labelledby="bookmarklet-heading">
      <div class="section-head">
        <h2 id="bookmarklet-heading" class="section-title">网页一键导入小书签</h2>
        <p class="section-desc">
          无需安装浏览器扩展，直接在任意英文新闻或博客页面提取正文导入 Learning OS。
        </p>
      </div>

      <div class="bookmarklet-box">
        <div class="bookmarklet-actions">
          <a
            href={bookmarkletHref}
            class="bookmarklet-pill"
            onclick={(e) => {
              e.preventDefault();
              bookmarkletHint = '请把「导入 Learning OS」按钮直接拖到浏览器书签栏，或点击右侧复制脚本。';
            }}
          >
            <Icon name="bookmark" size={14} />
            <span>导入 Learning OS</span>
          </a>

          <button type="button" class="btn btn-sm" onclick={copyBookmarklet}>
            <Icon name={copied ? 'check' : 'copy'} size={14} />
            <span>{copied ? '已复制脚本' : '复制脚本'}</span>
          </button>
        </div>

        {#if bookmarkletHint}
          <p class="muted-note">{bookmarkletHint}</p>
        {/if}

        <ol class="steps-list">
          <li>按 <code>Ctrl+Shift+B</code>（Mac 为 <code>⌘+Shift+B</code>）显示浏览器书签栏，把上方「导入 Learning OS」拖进书签栏（手机浏览器可复制脚本后新建书签粘贴到网址栏）。</li>
          <li>阅读英文网页时点击该书签，网页正文会直接传送到本应用并打开阅读。</li>
        </ol>
      </div>
    </section>
  </div>
</div>

<style>
  .page {
    max-width: 720px;
    width: 100%;
    margin: 0 auto;
    padding: 32px 24px 64px;
  }

  .page-head {
    margin-bottom: 24px;
  }

  .page-title {
    margin: 0;
    font-size: 24px;
    font-weight: 600;
    letter-spacing: -0.015em;
  }

  .page-subtitle {
    margin: 4px 0 0;
    font-size: 14px;
    color: var(--ink-2);
  }

  .sections {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .settings-card {
    background: var(--surface);
    border: 1px solid var(--rule);
    border-radius: 8px;
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .section-title {
    margin: 0;
    font-size: 16.5px;
    font-weight: 600;
    color: var(--ink);
  }

  .section-desc {
    margin: 4px 0 0;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .preset-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .preset-chip {
    padding: 4px 11px;
    font-size: 13px;
    border-radius: 5px;
    border: 1px solid var(--rule-strong);
    background: var(--paper);
    color: var(--ink-2);
    transition:
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .preset-chip:hover {
    color: var(--ink);
  }

  .preset-chip.is-active {
    background: var(--blue-wash);
    border-color: color-mix(in srgb, var(--blue-pencil) 40%, transparent);
    color: var(--blue-pencil);
    font-weight: 500;
  }

  .form-grid {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .field-group {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .field-label {
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-2);
  }

  .password-wrap {
    position: relative;
  }

  .password-input {
    padding-right: 40px;
  }

  .toggle-key-btn {
    position: absolute;
    right: 5px;
    top: 50%;
    transform: translateY(-50%);
  }

  .privacy-note {
    margin: 0;
    font-size: 12.5px;
    color: var(--ink-3);
    line-height: 1.5;
  }

  .form-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .voice-controls {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  .voice-select-wrap {
    flex: 1;
    min-width: 0;
  }

  .muted-note {
    margin: 0;
    font-size: 13px;
    color: var(--ink-2);
  }

  .bookmarklet-box {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .bookmarklet-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }

  .bookmarklet-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 14px;
    border-radius: 99px;
    background: var(--blue-wash);
    border: 1px dashed var(--blue-pencil);
    color: var(--blue-pencil);
    font-size: 13.5px;
    font-weight: 600;
    cursor: grab;
    text-decoration: none;
  }

  .bookmarklet-pill:hover {
    background: var(--blue-wash-strong);
    text-decoration: none;
  }

  .steps-list {
    margin: 0;
    padding-left: 18px;
    font-size: 13.5px;
    line-height: 1.65;
    color: var(--ink-2);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  code {
    font-family: var(--font-mono);
    font-size: 12px;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--surface-subtle);
    border: 1px solid var(--rule);
  }

  @media (max-width: 719px) {
    .page {
      padding: 20px 16px 32px;
    }

    .voice-controls {
      flex-direction: column;
      align-items: stretch;
    }
  }
</style>
