<script lang="ts">
  import PassagePicker from './PassagePicker.svelte';
  import {
    buildSpeakingPrompt,
    listArticles,
    listSpeakingReviews,
    onEnglishChanged,
    reviewSpeaking,
    saveSpeakingReview,
    type ArticleSummary,
    type SpeakingFocus,
    type SpeakingReview,
    type SpeakingTarget
  } from '../../lib';
  import { aiReady } from '../aiReady';
  import Icon from '../Icon.svelte';
  import SafeMarkdown from '../SafeMarkdown.svelte';
  import VoiceInputButton from '../VoiceInputButton.svelte';
  import { triggerVoiceShortcut } from '../voiceShortcut';
  import { insertDictatedText } from '../dictation';

  const FOCUS: { id: SpeakingFocus; label: string }[] = [
    { id: 'retell', label: '复述文章' },
    { id: 'discussion', label: '聊观点' },
    { id: 'interview', label: '模拟面试' },
    { id: 'cet_oral', label: '四六级口试' }
  ];
  const TARGETS: { id: SpeakingTarget; label: string; url?: string }[] = [
    { id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/' },
    { id: 'gemini', label: 'Gemini', url: 'https://gemini.google.com/' },
    { id: 'generic', label: '其他 AI' }
  ];

  let articles = $state<ArticleSummary[]>([]);
  let reviews = $state<SpeakingReview[]>([]);
  let articleId = $state('');
  let focus = $state<SpeakingFocus>('retell');
  let target = $state<SpeakingTarget>('chatgpt');
  let minutes = $state(10);
  let prompt = $state('');
  let copied = $state(false);
  let transcript = $state('');
  let busy = $state('');
  let error = $state('');
  let openReview = $state<string | null>(null);
  let transcriptEl = $state<HTMLTextAreaElement | null>(null);

  async function refresh() {
    const [a, r] = await Promise.all([listArticles(), listSpeakingReviews()]);
    articles = a.filter(a => a.role === 'english-reading' && a.readability === 'ok');
    reviews = r;
    if (!articleId && articles[0]) articleId = articles[0].id;
  }

  $effect(() => {
    void refresh();
    return onEnglishChanged(() => void refresh());
  });

  async function build() {
    busy = 'build';
    error = '';
    try {
      prompt = await buildSpeakingPrompt({ articleId: articleId || undefined, focus, target, minutes });
      copied = false;
    } catch (e) {
      error = e instanceof Error ? e.message : '生成失败';
    } finally {
      busy = '';
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(prompt);
      copied = true;
    } catch {
      error = '复制失败，请手动全选复制。';
    }
  }

  async function saveBack() {
    if (!transcript.trim()) return;
    busy = 'save';
    error = '';
    try {
      const r = await saveSpeakingReview({ articleId: articleId || undefined, focus, prompt, transcript: transcript.trim() });
      transcript = '';
      openReview = r.id;
      if (aiReady()) await reviewSpeaking(r.id);
    } catch (e) {
      error = e instanceof Error ? e.message : '保存失败';
    } finally {
      busy = '';
    }
  }

  async function feedback(id: string) {
    busy = id;
    error = '';
    try {
      await reviewSpeaking(id);
    } catch (e) {
      error = e instanceof Error ? e.message : '复盘失败';
    } finally {
      busy = '';
    }
  }

  let targetUrl = $derived(TARGETS.find((t) => t.id === target)?.url);
</script>

<div class="speaking">
  <p class="v-hint lead">
    沉浸口语不重复造轮子：这里按你刚读的文章、最近的生词和常犯的错误，生成一段专属提示词。贴给 ChatGPT 或 Gemini 的语音模式聊完，再把对话贴回来复盘。
  </p>

  <PassagePicker select={async id => { await refresh(); articleId = id; prompt = ''; }} />
  <ol class="steps">
    <li>
      <h3>选素材</h3>
      <div class="v-form-grid">
        <label class="v-field">文章
          <select bind:value={articleId}>
            <option value="">不限定文章</option>
            {#each articles as a (a.id)}<option value={a.id}>{a.title}</option>{/each}
          </select>
        </label>
        <label class="v-field">练什么
          <select bind:value={focus}>{#each FOCUS as f (f.id)}<option value={f.id}>{f.label}</option>{/each}</select>
        </label>
        <label class="v-field">用哪个 AI
          <select bind:value={target}>{#each TARGETS as t (t.id)}<option value={t.id}>{t.label}</option>{/each}</select>
        </label>
        <label class="v-field">时长（分钟）<input type="number" min="3" max="40" bind:value={minutes} /></label>
      </div>
      <div class="v-actions">
        <button type="button" class="btn btn-primary" disabled={busy === 'build'} onclick={build}>
          <Icon name="sparkles" size={15} />生成提示词
        </button>
      </div>
    </li>

    {#if prompt}
      <li>
        <h3>复制给 AI，开口练</h3>
        <pre class="prompt">{prompt}</pre>
        <div class="v-actions">
          <button type="button" class="btn btn-sm" onclick={copy}><Icon name={copied ? 'check' : 'copy'} size={13} />{copied ? '已复制' : '复制'}</button>
          {#if targetUrl}
            <a class="btn btn-sm btn-ghost" href={targetUrl} target="_blank" rel="noopener noreferrer">
              <Icon name="external" size={13} />打开 {TARGETS.find((t) => t.id === target)?.label}
            </a>
          {/if}
        </div>
      </li>
    {/if}

    <li data-voice-scope>
      <div class="transcript-head">
        <h3>聊完把对话贴回来</h3>
        <VoiceInputButton
          language="auto"
          disabled={busy === 'save'}
          title="语音输入对话内容"
          onText={(t) => void insertDictatedText(transcriptEl, transcript, (v) => (transcript = v), t)}
        />
      </div>
      <textarea bind:this={transcriptEl} onkeydown={(e) => triggerVoiceShortcut(e, transcriptEl)} class="v-input transcript" bind:value={transcript} placeholder="把整段对话复制粘贴到这里"></textarea>
      <div class="v-actions">
        <button type="button" class="btn" disabled={!transcript.trim() || busy === 'save'} onclick={saveBack}>
          {busy === 'save' ? '正在复盘…' : aiReady() ? '保存并复盘' : '保存'}
        </button>
        <span class="v-hint">会统计你实际用上了哪些收藏的生词，记作「口语运用」的证据。</span>
      </div>
    </li>
  </ol>

  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}

  {#if reviews.length > 0}
    <section class="v-section">
      <h2 class="v-section-title">口语记录 <small>{reviews.length} 次</small></h2>
      <ul class="v-list">
        {#each reviews as r (r.id)}
          <li>
            <button type="button" class="v-row" aria-expanded={openReview === r.id} onclick={() => (openReview = openReview === r.id ? null : r.id)}>
              <Icon name="mic" size={16} />
              <span class="v-row-main">
                <span class="v-row-title">{FOCUS.find((f) => f.id === r.focus)?.label} · {new Date(r.createdAt).toLocaleDateString('zh-CN')}</span>
                <span class="v-row-meta">
                  {#if r.usedWords.length}<span>用上了 {r.usedWords.slice(0, 6).join('、')}{r.usedWords.length > 6 ? ' 等' : ''}</span>{/if}
                  {#if !r.feedbackMarkdown}<span>还没复盘</span>{/if}
                </span>
              </span>
            </button>
            {#if openReview === r.id}
              <div class="review">
                {#if r.feedbackMarkdown}
                  <SafeMarkdown source={r.feedbackMarkdown} compact={true} />
                {:else}
                  <button type="button" class="btn btn-sm" disabled={busy === r.id || !aiReady()} onclick={() => feedback(r.id)}><Icon name="sparkles" size={16} />
                    {busy === r.id ? '复盘中…' : '让 AI 复盘'}
                  </button>
                {/if}
                <details><summary>原始对话</summary><pre class="prompt">{r.transcript}</pre></details>
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  .speaking { display: flex; flex-direction: column; gap: 10px; }
  .lead { margin: 0 0 6px; max-width: 66ch; }
  .steps { margin: 0; padding: 0 0 0 20px; display: flex; flex-direction: column; gap: 22px; }
  .steps h3 { margin: 0 0 10px; font-size: 15px; color: var(--ink); }
  .prompt { margin: 0; padding: 14px 16px; border-radius: 10px; background: var(--paper-2); border: 1px solid var(--rule);
    white-space: pre-wrap; font-family: var(--font-reading, serif); font-size: 14.5px; line-height: 1.7; max-height: 320px; overflow: auto; }
  .transcript-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 10px; }
  .transcript-head h3 { margin: 0; }
  .transcript { min-height: 160px !important; }
  .review { padding: 4px 4px 16px 34px; display: flex; flex-direction: column; gap: 10px; font-size: 14px; }
  .review summary { cursor: pointer; font-size: 13px; color: var(--ink-3); }
</style>
