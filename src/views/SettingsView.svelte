<script lang="ts">
  import { tick } from 'svelte';
  import {
    AI_PRESETS,
    AiError,
    FREE_AI,
    bookmarkletSource,
    getAiSettings,
    getDailyGoal,
    getVoiceId,
    listVoices,
    setAiSettings,
    setDailyGoal,
    setVoiceId,
    speakWord,
    testAiConnection,
    ttsSupported,
    type AiPreset,
    type VoiceInfo
  } from '../lib';
  import { getTheme, setTheme, THEME_OPTIONS, type ThemeId } from '../components/theme';
  import { downloadDictionary, offline, promptInstall, refreshDictionaryStatus } from '../components/offline.svelte';
  import AccountSettingsCard from '../components/AccountSettingsCard.svelte';
  import Icon from '../components/Icon.svelte';

  interface Props {
    focusSection?: 'ai' | 'account' | null;
    onFocusHandled?: () => void;
  }

  let { focusSection = null, onFocusHandled }: Props = $props();

  let aiSectionEl = $state<HTMLElement | null>(null);

  // Offline & install
  let installMessage = $state('');
  let dictPct = $derived(Math.round((offline.dictCached / offline.dictTotal) * 100));
  $effect(() => {
    if (offline.ready) void refreshDictionaryStatus();
  });

  async function handleInstall() {
    installMessage = '';
    const accepted = await promptInstall();
    installMessage = accepted ? '已安装，可以从桌面或开始菜单打开 Learning OS。' : '已取消安装，之后可以随时在这里再装。';
  }
  let apiKeyInputEl = $state<HTMLInputElement | null>(null);

  $effect(() => {
    if (focusSection !== 'ai') return;
    void tick().then(() => {
      aiSectionEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (!apiKey.trim()) {
        apiKeyInputEl?.focus({ preventScroll: true });
      }
      onFocusHandled?.();
    });
  });

  // Theme appearance state
  let currentTheme = $state<ThemeId>(getTheme());

  function selectTheme(id: ThemeId) {
    currentTheme = id;
    setTheme(id);
  }

  // Daily goal state
  const GOAL_PRESETS = [500, 1000, 2000] as const;
  const initialGoal = getDailyGoal();
  let dailyGoal = $state(initialGoal);
  let customMode = $state(!GOAL_PRESETS.includes(initialGoal as (typeof GOAL_PRESETS)[number]));
  let customGoalInput = $state(String(initialGoal));
  let goalNotice = $state<{ kind: 'success' | 'error'; text: string } | null>(null);

  function selectGoalPreset(val: number) {
    customMode = false;
    dailyGoal = val;
    customGoalInput = String(val);
    setDailyGoal(val);
    goalNotice = { kind: 'success', text: `每日阅读目标已设为 ${val.toLocaleString()} 词。` };
  }

  function enableCustomGoal() {
    customMode = true;
    customGoalInput = String(dailyGoal);
    goalNotice = null;
  }

  function applyCustomGoal(e: SubmitEvent) {
    e.preventDefault();
    const parsed = Math.round(Number(customGoalInput));
    if (!Number.isFinite(parsed) || parsed < 100) {
      goalNotice = { kind: 'error', text: '请输入不小于 100 的每日目标词数。' };
      return;
    }
    dailyGoal = parsed;
    customGoalInput = String(parsed);
    setDailyGoal(parsed);
    customMode = !GOAL_PRESETS.includes(parsed as (typeof GOAL_PRESETS)[number]);
    goalNotice = { kind: 'success', text: `每日阅读目标已设为 ${parsed.toLocaleString()} 词。` };
  }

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

  const DEEPSEEK = AI_PRESETS[0];
  let isCustom = $derived(baseUrl.trim() !== DEEPSEEK.baseUrl);
  // What was typed under 「第三方」, kept while the user flips to DeepSeek and back.
  let customDraft = { baseUrl: isCustomUrl(existingAi?.baseUrl) ? existingAi!.baseUrl : '', model: isCustomUrl(existingAi?.baseUrl) ? existingAi!.model : '' };
  let baseUrlInputEl = $state<HTMLInputElement | null>(null);

  function isCustomUrl(url?: string) {
    return Boolean(url?.trim()) && url!.trim() !== DEEPSEEK.baseUrl;
  }

  function applyPreset(preset: AiPreset) {
    if (isCustom) customDraft = { baseUrl, model };
    baseUrl = preset.baseUrl;
    model = preset.model;
    aiNotice = null;
  }

  function useFreeAi() {
    if (!isCustom) customDraft = { baseUrl: FREE_AI.baseUrl, model: FREE_AI.model };
    baseUrl = FREE_AI.baseUrl;
    model = FREE_AI.model;
    aiNotice = { kind: 'success', text: `已填入${FREE_AI.name}的接口地址和模型，粘贴你申请的 API Key 后点「测试连接」。` };
    apiKeyInputEl?.focus();
  }

  function useCustom() {
    aiNotice = null;
    if (!isCustom) {
      baseUrl = customDraft.baseUrl;
      model = customDraft.model;
    }
    baseUrlInputEl?.focus();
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
    <p class="page-subtitle">管理账号与同步、界面配色与每日目标，配置语境 AI、朗读发音与网页导入小书签。</p>
  </header>

  <div class="sections">
    <!-- Account & Sync Section -->
    <AccountSettingsCard focusRequested={focusSection === 'account'} {onFocusHandled} />

    <!-- Appearance / Theme Section -->
    <section class="tile-card settings-card" aria-labelledby="theme-heading">
      <div class="section-head">
        <h2 id="theme-heading" class="section-title">外观配色</h2>
        <p class="section-desc">四套纸面与墨水配色，切换后立即生效，深色环境自动适配。</p>
      </div>

      <div class="theme-grid" role="group" aria-label="选择外观配色">
        {#each THEME_OPTIONS as opt (opt.id)}
          {@const active = currentTheme === opt.id}
          <button
            type="button"
            class="theme-btn"
            class:is-active={active}
            aria-pressed={active}
            onclick={() => selectTheme(opt.id)}
          >
            <span class="theme-swatches" aria-hidden="true">
              <span class="swatch-primary" style="background: {opt.swatch};"></span>
              <span class="swatch-accent" style="background: {opt.accent};"></span>
            </span>
            <span class="theme-meta">
              <span class="theme-name">{opt.label}</span>
              <span class="theme-desc">{opt.desc}</span>
            </span>
            {#if active}
              <span class="theme-check" aria-hidden="true">
                <Icon name="check" size={15} />
              </span>
            {/if}
          </button>
        {/each}
      </div>
    </section>

    <!-- Daily Goal Section -->
    <section class="tile-card settings-card" aria-labelledby="goal-heading">
      <div class="section-head">
        <h2 id="goal-heading" class="section-title">每日阅读目标</h2>
        <p class="section-desc">
          用于首页进度环与最近 14 天热力图着色，当前目标为 <b>{dailyGoal.toLocaleString()}</b> 词/天。
        </p>
      </div>

      <div class="goal-chips" role="group" aria-label="每日目标词数">
        {#each GOAL_PRESETS as preset}
          <button
            type="button"
            class="preset-chip"
            class:is-active={!customMode && dailyGoal === preset}
            onclick={() => selectGoalPreset(preset)}
          >
            {preset.toLocaleString()} 词
          </button>
        {/each}
        <button
          type="button"
          class="preset-chip"
          class:is-active={customMode}
          onclick={enableCustomGoal}
        >
          自定义
        </button>
      </div>

      {#if customMode}
        <form class="custom-goal-form" onsubmit={applyCustomGoal}>
          <label class="sr-only" for="custom-daily-goal">自定义每日词数目标</label>
          <input
            id="custom-daily-goal"
            type="number"
            min="100"
            max="50000"
            step="50"
            class="field-input custom-goal-input"
            placeholder="输入每日目标词数（≥ 100）"
            bind:value={customGoalInput}
          />
          <button type="submit" class="btn btn-primary">应用</button>
        </form>
      {/if}

      {#if goalNotice}
        <div
          class="alert"
          class:alert-success={goalNotice.kind === 'success'}
          class:alert-error={goalNotice.kind === 'error'}
          role={goalNotice.kind === 'error' ? 'alert' : 'status'}
        >
          {goalNotice.text}
        </div>
      {/if}
    </section>

    <!-- Offline & Install Section -->
    <section class="tile-card settings-card" aria-labelledby="offline-heading">
      <div class="section-head">
        <h2 id="offline-heading" class="section-title">离线与安装</h2>
        <p class="section-desc">
          安装后可以像应用一样从桌面打开；断网时已导入的文章、查词、复习和统计都能照常使用，AI 释义、翻译和网页导入需要联网。
        </p>
      </div>

      {#if !offline.supported}
        <p class="offline-line">当前打开方式不支持离线（需要通过 https 或本机地址打开正式构建版本）。</p>
      {:else}
        <ul class="offline-status">
          <li>
            <span class="offline-dot" class:is-on={offline.ready}></span>
            应用离线缓存：{offline.ready ? '已就绪' : '准备中…'}
          </li>
          <li>
            <span class="offline-dot" class:is-on={offline.dictCached >= offline.dictTotal}></span>
            离线词典：{offline.dictCached >= offline.dictTotal
              ? '已全部下载（约 6.5 MB）'
              : `${offline.dictCached} / ${offline.dictTotal} 部分（${dictPct}%）`}
          </li>
          <li>
            <span class="offline-dot" class:is-on={offline.installed}></span>
            {offline.installed ? '正在以已安装的应用运行' : '尚未安装到桌面'}
          </li>
        </ul>

        {#if offline.dictCached < offline.dictTotal}
          <div class="offline-progress" aria-hidden="true"><i style:width="{dictPct}%"></i></div>
        {/if}

        <div class="offline-actions">
          {#if offline.dictCached < offline.dictTotal}
            <button
              type="button"
              class="btn btn-primary"
              disabled={offline.dictDownloading || !offline.online}
              onclick={() => void downloadDictionary()}
            >
              {offline.dictDownloading ? '正在下载词典…' : '下载离线词典'}
            </button>
          {/if}
          {#if offline.canInstall && !offline.installed}
            <button type="button" class="btn btn-primary" onclick={handleInstall}>安装到桌面</button>
          {:else if !offline.installed}
            <p class="offline-line">
              如果没有看到安装按钮：在浏览器地址栏右侧点「安装」图标，或在浏览器菜单里选「安装 Learning OS」。
            </p>
          {/if}
        </div>

        {#if offline.dictError}
          <div class="alert alert-error" role="alert">{offline.dictError}</div>
        {/if}
        {#if installMessage}
          <div class="alert alert-success" role="status">{installMessage}</div>
        {/if}
      {/if}
    </section>

    <!-- AI Section -->
    <section
      id="ai-section"
      bind:this={aiSectionEl}
      class="tile-card settings-card"
      aria-labelledby="ai-heading"
    >
      <div class="section-head">
        <h2 id="ai-heading" class="section-title">语境释义 AI</h2>
        <p class="section-desc">
          配置 OpenAI 兼容接口后，点词卡片上会出现「看语境释义」，按当前句子解释词义。
        </p>
      </div>

      <div class="preset-row" role="group" aria-label="选择服务商">
        <button type="button" class="preset-chip" class:is-active={!isCustom} onclick={() => applyPreset(DEEPSEEK)}>
          {DEEPSEEK.label}
        </button>
        <button type="button" class="preset-chip" class:is-active={isCustom} onclick={useCustom}>第三方</button>
      </div>

      {#if isCustom}
        <p class="custom-hint">
          支持任何兼容 OpenAI 接口的服务，例如中转站、自建网关或其他厂商。接口地址填服务商给的 Base URL，一般以 /v1 结尾；模型名按服务商后台显示的填写。本机运行的服务（如 wb2api）直接填 http://127.0.0.1:端口/v1，应用会自动绕过跨域限制。如果在线服务测试提示无法访问，多半是它不允许浏览器直接调用（跨域）。
        </p>
      {/if}

      <form class="form-grid" onsubmit={saveAi}>
        <div class="field-group">
          <label class="field-label" for="ai-base-url">Base URL</label>
          <input
            bind:this={baseUrlInputEl}
            id="ai-base-url"
            type="url"
            class="field-input"
            placeholder={isCustom ? 'https://你的服务商地址/v1' : DEEPSEEK.baseUrl}
            bind:value={baseUrl}
          />
        </div>

        <div class="field-group">
          <label class="field-label" for="ai-api-key">API Key</label>
          <div class="password-wrap">
            <input
              bind:this={apiKeyInputEl}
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
            placeholder={isCustom ? '按服务商提供的模型名填写' : DEEPSEEK.model}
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

      <div class="free-ai">
        <p class="free-ai-title">没有付费 API？可以先用免费的{FREE_AI.name}</p>
        <ol class="free-ai-steps">
          <li>
            打开
            <a href={FREE_AI.signupUrl} target="_blank" rel="noopener noreferrer">书生 API 密钥页面</a>
            ，注册登录后新建一个 API Token（sk 开头的密钥只显示一次，记得复制保存）。
          </li>
          <li>点下面的按钮填入接口地址和模型，再把密钥粘贴到 API Key。</li>
          <li>点「测试连接」，成功后保存。</li>
        </ol>
        <button type="button" class="btn" onclick={useFreeAi}>填入{FREE_AI.name}配置</button>
        <p class="free-ai-note">免费额度和调用频率以书生平台的规定为准。书生的接口不允许浏览器直接调用，需要通过本机启动的 Learning OS 使用。</p>
      </div>
    </section>

    <!-- Voice Section -->
    <section class="tile-card settings-card" aria-labelledby="voice-heading">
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
            class="btn btn-accent"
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
    <section class="tile-card settings-card" aria-labelledby="bookmarklet-heading">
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
    max-width: 760px;
    width: 100%;
    margin: 0 auto;
    padding: 28px 24px 72px;
  }

  .page-head {
    margin-bottom: 24px;
  }

  .page-title {
    margin: 0;
    font-family: var(--serif);
    font-size: 28px;
    font-weight: 600;
    letter-spacing: -0.015em;
    color: var(--ink);
  }

  .page-subtitle {
    margin: 6px 0 0;
    font-size: 14px;
    color: var(--ink-2);
  }

  .sections {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .settings-card {
    padding: 22px 24px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .section-title {
    margin: 0;
    font-family: var(--serif);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .section-desc {
    margin: 4px 0 0;
    font-size: 13.5px;
    color: var(--ink-2);
  }

  .offline-status {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 8px;
    font-size: 14px;
    color: var(--ink);
  }

  .offline-status li {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .offline-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex: none;
    background: var(--rule-strong);
  }

  .offline-dot.is-on {
    background: var(--accent);
  }

  .offline-progress {
    height: 4px;
    border-radius: 2px;
    overflow: hidden;
    margin-top: 12px;
    background: var(--rule);
  }

  .offline-progress i {
    display: block;
    height: 100%;
    background: var(--accent);
    transition: width 0.3s ease;
  }

  .offline-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-top: 14px;
  }

  .offline-line {
    margin: 0;
    font-size: 13px;
    color: var(--ink-2);
  }

  .section-desc b {
    color: var(--green-800);
    font-weight: 600;
  }

  /* Theme grid */
  .theme-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 10px;
  }

  .theme-btn {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    text-align: left;
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease,
      transform var(--duration-fast) ease;
  }

  .theme-btn:hover {
    border-color: var(--rule-strong);
    transform: translateY(-1px);
  }

  .theme-btn.is-active {
    background: var(--green-wash);
    border-color: var(--green-700);
  }

  .theme-swatches {
    position: relative;
    width: 30px;
    height: 30px;
    flex-shrink: 0;
  }

  .swatch-primary {
    display: block;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 2px solid var(--card);
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.16);
  }

  .swatch-accent {
    position: absolute;
    right: 0;
    bottom: 0;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    border: 2px solid var(--card);
  }

  .theme-meta {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .theme-name {
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
  }

  .theme-btn.is-active .theme-name {
    color: var(--green-800);
  }

  .theme-desc {
    font-size: 11.5px;
    color: var(--ink-3);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .theme-check {
    color: var(--green-700);
    flex-shrink: 0;
    display: inline-flex;
  }

  /* Daily goal */
  .goal-chips,
  .preset-row {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
  }

  .free-ai {
    margin-top: 20px;
    padding-top: 18px;
    border-top: 1px solid var(--rule);
  }

  .free-ai-title {
    margin: 0 0 8px;
    font-weight: 600;
    font-size: 14.5px;
    color: var(--ink);
  }

  .free-ai-steps {
    margin: 0 0 14px;
    padding-left: 1.3em;
    display: grid;
    gap: 4px;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .free-ai-steps a {
    color: var(--ink);
    text-decoration: underline;
    text-decoration-color: var(--accent);
    text-underline-offset: 3px;
  }

  .free-ai-note {
    margin: 12px 0 0;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .custom-hint {
    margin: 0 0 14px;
    font-size: 13px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .preset-chip {
    padding: 5px 13px;
    font-size: 13px;
    font-weight: 500;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    transition:
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }

  .preset-chip:hover {
    border-color: var(--rule-strong);
    color: var(--ink);
  }

  .preset-chip.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 40%, transparent);
    color: var(--green-800);
    font-weight: 600;
  }

  .custom-goal-form {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .custom-goal-input {
    max-width: 240px;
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
    padding: 7px 15px;
    border-radius: 99px;
    background: var(--brass-wash);
    border: 1px dashed var(--brass);
    color: var(--green-800);
    font-size: 13.5px;
    font-weight: 600;
    cursor: grab;
    text-decoration: none;
    transition: background-color var(--duration-fast) ease;
  }

  .bookmarklet-pill:hover {
    background: var(--brass-soft);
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
    padding: 1px 6px;
    border-radius: 5px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }

  @media (max-width: 719px) {
    .page {
      padding: 18px 16px 36px;
    }

    .page-title {
      font-size: 24px;
    }

    .settings-card {
      padding: 18px 16px;
    }

    .theme-grid {
      grid-template-columns: 1fr;
    }

    .voice-controls {
      flex-direction: column;
      align-items: stretch;
    }
  }
</style>
