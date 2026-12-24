<script lang="ts">
  import { untrack } from 'svelte';
  import {
    AiError, deleteWritingAttempt, nextPracticePrompt, generatePracticePrompt,
    getEnglishErrorProfile,
    gradeWriting,
    listWritingAttempts,
    onEnglishChanged,
    articlePracticePrompt,
    recentPracticeArticles,
    saveExpression,
    type ArticleSummary,
    type EnglishErrorProfile,
    type PracticePrompt,
    type WritingAttempt,
    type WritingIssueKind,
    type WritingTaskKind
  } from '../../lib';
  import { aiReady } from '../aiReady';
  import Icon from '../Icon.svelte';
  import ImageTextImport from '../ImageTextImport.svelte';
  import VoiceInputButton from '../VoiceInputButton.svelte';
  import { triggerVoiceShortcut } from '../voiceShortcut';
  import { insertDictatedText } from '../dictation';
  import ArticleSourceCard from './ArticleSourceCard.svelte';

  interface Props {
    kind: WritingTaskKind;
    onGoSettings: () => void;
  }

  let { kind, onGoSettings }: Props = $props();

  const ISSUE_LABEL: Record<WritingIssueKind, string> = {
    grammar: '语法', chinglish: '中式表达', word_choice: '用词', structure: '结构', spelling: '拼写'
  };

  let level = $state<'cet4' | 'cet6'>('cet4');
  let prompt = $state('');
  let promptTitle = $state('');
  let source = $state('');
  let text = $state('');
  let grading = $state(false);
  let ocrBusy = $state(false);
  let error = $state('');
  let result = $state<WritingAttempt | null>(null);
  let history = $state<WritingAttempt[]>([]);
  let profile = $state<EnglishErrorProfile | null>(null);
  let savedExpr = $state<Set<string>>(new Set());
  let abort: AbortController | null = null;
  let promptEl = $state<HTMLTextAreaElement | null>(null);
  let sourceEl = $state<HTMLTextAreaElement | null>(null);
  let essayEl = $state<HTMLTextAreaElement | null>(null);

  // D1: article-sourced practice (recent read articles → writing / zh_to_en prompt).
  let recent = $state<ArticleSummary[]>([]);
  let selectedArticleId = $state('');
  let sourceMode = $state<'article' | 'bank'>('bank');
  let promptSource = $state<'builtin' | 'ai' | 'article'>('builtin');
  let articleBlocked = $state<'' | 'no-ai' | 'no-cache' | 'error'>('');
  let articlePromptError = $state('');
  let targetWords = $state<string[]>([]);
  let reference = $state('');
  let sourceSeq = 0;

  let words = $derived(text.trim() ? text.trim().split(/\s+/).length : 0);
  let target = $derived(kind === 'cet_writing' ? (level === 'cet4' ? '120–180 词' : '150–200 词') : '');
  let articleUsable = $derived(sourceMode === 'article' && !articleBlocked);

  async function refresh() {
    const [h, p] = await Promise.all([listWritingAttempts(kind), getEnglishErrorProfile()]);
    history = h;
    profile = p;
  }

  $effect(() => {
    void kind;
    untrack(() => {
      result = null;
      error = '';
      prompt = '';
      promptTitle = '';
      source = '';
      text = '';
      targetWords = [];
      reference = '';
      promptSource = 'builtin';
      sourceMode = 'bank';
      articleBlocked = '';
      articlePromptError = '';
      selectedArticleId = '';
      recent = [];
      void refresh();
      void initSource();
    });
    return onEnglishChanged(() => void refresh());
  });

  let generating = $state(false);
  let generation: AbortController | null = null;
  $effect(() => () => generation?.abort());

  async function initSource() {
    const seq = ++sourceSeq;
    let list: ArticleSummary[] = [];
    try {
      list = await recentPracticeArticles(5);
    } catch {
      list = [];
    }
    if (seq !== sourceSeq) return;
    recent = list;
    if (list.length === 0) {
      // No article has been read yet: keep the old behaviour exactly.
      sourceMode = 'bank';
      return;
    }
    selectedArticleId = list[0].id;
    await loadArticlePrompt(list[0].id, seq);
  }

  async function loadArticlePrompt(articleId: string, seq = sourceSeq) {
    if (grading || generating) return;
    generating = true;
    error = '';
    articlePromptError = '';
    articleBlocked = '';
    sourceMode = 'article';
    const controller = generation = new AbortController();
    try {
      const task = await articlePracticePrompt({ kind, level, articleId, signal: controller.signal });
      if (controller.signal.aborted || seq !== sourceSeq) return;
      applyPrompt(task, 'article');
      sourceMode = 'article';
      text = '';
      result = null;
    } catch (e) {
      if (controller.signal.aborted || seq !== sourceSeq) return;
      if (e instanceof AiError && e.code === 'no-key') {
        articleBlocked = kind === 'cet_writing' ? 'no-ai' : 'no-cache';
      } else {
        articleBlocked = 'error';
        articlePromptError = e instanceof Error ? e.message : '按文章出题失败';
      }
      sourceMode = 'bank';
      promptSource = 'builtin';
      targetWords = [];
      reference = '';
      // Missing AI (or no cache) falls back to the built-in question bank.
      try {
        const bank = await nextPracticePrompt({ kind, level });
        if (controller.signal.aborted || seq !== sourceSeq) return;
        applyPrompt(bank, 'builtin');
        text = '';
        result = null;
      } catch (bankErr) {
        if (!controller.signal.aborted && seq === sourceSeq) {
          error = bankErr instanceof Error ? bankErr.message : '出题失败，请重试。';
        }
      }
      if (articleBlocked === 'error' && articlePromptError && !error) error = articlePromptError;
    } finally {
      if (generation === controller) generation = null;
      generating = false;
    }
  }

  function applyPrompt(task: PracticePrompt, src: 'builtin' | 'ai' | 'article') {
    promptTitle = kind === 'cet_writing' ? task.title : '';
    prompt = kind === 'cet_writing' ? task.body : task.title;
    source = kind === 'zh_to_en' ? task.body : '';
    targetWords = src === 'article' ? (task.targetWords ?? []) : [];
    reference = kind === 'zh_to_en' && src === 'article' ? (task.reference ?? '') : '';
    promptSource = src;
  }

  async function changePrompt(ai: boolean, skipConfirm = false) {
    if (grading || generating) return;
    if (!skipConfirm && text.trim() && !confirm('换题会清空当前作答，继续吗？')) return;
    generating = true;
    error = '';
    const controller = generation = new AbortController();
    try {
      const task = ai
        ? await generatePracticePrompt({ kind, level, signal:controller.signal })
        : await nextPracticePrompt({ kind, level });
      if (controller.signal.aborted) return;
      applyPrompt(task, ai ? 'ai' : 'builtin');
      sourceMode = 'bank';
      text = '';
      result = null;
    } catch (e) {
      if (!controller.signal.aborted) error = e instanceof Error ? e.message : '出题失败，请重试。';
    } finally {
      if (generation === controller) generation = null;
      generating = false;
    }
  }

  async function useBank() {
    if (grading || generating) return;
    if (text.trim() && !confirm('换成题库题会清空当前作答，继续吗？')) return;
    articleBlocked = '';
    articlePromptError = '';
    sourceMode = 'bank';
    await changePrompt(false, true);
  }

  async function changeArticle(id: string) {
    if (grading || generating || id === selectedArticleId) return;
    if (text.trim() && !confirm('换文章会清空当前作答，继续吗？')) return;
    selectedArticleId = id;
    await loadArticlePrompt(id);
  }

  async function backToArticle() {
    if (!selectedArticleId || grading || generating) return;
    if (text.trim() && !confirm('换回读过的文章会清空当前作答，继续吗？')) return;
    await loadArticlePrompt(selectedArticleId);
  }

  async function rerollArticle() {
    if (!selectedArticleId || grading || generating) return;
    if (text.trim() && !confirm('换题会清空当前作答，继续吗？')) return;
    await loadArticlePrompt(selectedArticleId);
  }

  async function handleLevelChange() {
    if (grading || generating) return;
    if (articleUsable && selectedArticleId && !text.trim()) {
      await loadArticlePrompt(selectedArticleId);
    }
  }

  async function fillPromptFromImage(recognized: string): Promise<boolean> {
    const next = recognized.trim();
    if (!next) {
      error = '没有从图片中识别到文字，请换一张更清晰、光线均匀的照片。';
      return false;
    }
    if (prompt.trim() && prompt.trim() !== next && !confirm('用图片识别结果替换当前题目吗？')) {
      return false;
    }
    prompt = next;
    promptTitle = '';
    error = '';
    return true;
  }

  async function fillSourceFromImage(recognized: string): Promise<boolean> {
    const next = recognized.trim();
    if (!next) {
      error = '没有从图片中识别到文字，请换一张更清晰、光线均匀的照片。';
      return false;
    }
    if (source.trim() && source.trim() !== next && !confirm('用图片识别结果替换当前中文原文吗？')) {
      return false;
    }
    source = next;
    error = '';
    return true;
  }

  async function fillTextFromImage(recognized: string, autoGrade: boolean): Promise<boolean> {
    const next = recognized.trim();
    if (!next) {
      error = '没有从图片中识别到文字，请换一张更清晰、光线均匀的照片。';
      return false;
    }
    if (!autoGrade && text.trim() && text.trim() !== next && !confirm('用图片识别结果替换当前作答吗？')) {
      return false;
    }
    text = next;
    error = '';
    result = null;
    if (autoGrade) {
      await grade();
      return !error;
    }
    return true;
  }

  async function grade() {
    if (!text.trim()) return;
    if (!aiReady()) {
      error = '还没配好 AI。可以用账号登录，也可以自己填 API Key，配好后即可批改。';
      return;
    }
    grading = true;
    error = '';
    const controller = new AbortController();
    abort = controller;
    try {
      const payload = {
        kind, level,
        prompt: prompt.trim(),
        text: text.trim(),
        ...(kind === 'zh_to_en' ? { source: source.trim() } : {}),
        ...(kind === 'zh_to_en' && reference.trim() ? { reference: reference.trim() } : {})
      };
      result = await gradeWriting(payload, controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) error = e instanceof Error ? e.message : '批改失败';
    } finally {
      grading = false;
      abort = null;
    }
  }

  async function keep(expr: string) {
    await saveExpression({ text: expr, source: 'writing', sourceId: result?.id });
    savedExpr = new Set([...savedExpr, expr]);
  }

  function reopen(a: WritingAttempt) {
    result = a;
    level = a.level;
    promptTitle = '';
    prompt = a.prompt;
    source = a.source ?? '';
    text = a.text;
    reference = '';
    targetWords = [];
    promptSource = 'builtin';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  let topKinds = $derived.by(() => {
    if (!profile) return [];
    return (Object.entries(profile.byKind) as [WritingIssueKind, number][])
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1]);
  });
</script>

<div class="writing">
  {#if recent.length > 0}
    {#if articleUsable}
      <ArticleSourceCard
        articles={recent}
        selectedId={selectedArticleId}
        hint={kind === 'cet_writing'
          ? '题目会围绕这篇文章的话题出，并要求用上你收藏的 2–3 个生词。'
          : '从文章里挑 1–3 句，优先挑含收藏生词的句子，其次挑长句。'}
        meta={kind === 'cet_writing' && targetWords.length > 0 ? `用上收藏词 ${targetWords.length} 个` : kind === 'zh_to_en' ? '来自文章' : ''}
        badge={kind === 'zh_to_en' && !aiReady() ? '段落译文缓存 · 不调 AI' : ''}
        badgeTone="ok"
        disabled={generating || grading}
        onSelect={changeArticle}
        secondaryLabel="换成题库题"
        onSecondary={useBank}
      />
    {:else if articleBlocked}
      <ArticleSourceCard
        articles={recent}
        selectedId={selectedArticleId}
        disabled
        lockedTitle={articleBlocked === 'no-ai'
          ? '配好 AI 后可以按你读过的文章出题'
          : articleBlocked === 'no-cache'
            ? '这篇还没有可用的中文译文'
            : '这篇文章暂时出不了题'}
        lockedNote={articleBlocked === 'no-ai'
          ? '可以用账号登录，也可以自己填 API Key；现在先用题库题。'
          : articleBlocked === 'no-cache'
            ? '配好 AI 后可以按你读过的文章出汉译英，现在先用题库题。'
            : (articlePromptError || '现在先用题库题，稍后再试。')}
        onGoSettings={onGoSettings}
        onSelect={() => {}}
      />
    {:else}
      <div class="bank-bar">
        <span>正在用题库题 · 内置原创题和 AI 出题都还在</span>
        {#if selectedArticleId}
          <button type="button" class="btn btn-sm" disabled={generating || grading} onclick={() => void backToArticle()}><Icon name="sync" size={16} />改用读过的文章</button>
        {/if}
      </div>
    {/if}
  {/if}

  <div class="v-actions">
    {#if articleUsable}
      <button type="button" class="btn btn-sm" disabled={generating || grading} onclick={() => void rerollArticle()}><Icon name="rotate" size={16} />
        {generating ? '出题中…' : '换一题'}
      </button>
      {#if generating}<button type="button" class="btn btn-sm btn-ghost" onclick={() => generation?.abort()}><Icon name="stop" size={16} />停止出题</button>{/if}
      <span class="v-hint">{kind === 'cet_writing' ? '换一题仍围绕这篇文章出题；题目由 AI 生成。' : '换一题会从文章里换一组句子。'}</span>
    {:else}
      <button type="button" class="btn btn-sm" disabled={generating || grading} onclick={() => void changePrompt(false)}><Icon name="rotate" size={16} />换一题</button>
      {#if aiReady()}
        <button type="button" class="btn btn-sm" disabled={generating || grading} onclick={() => void changePrompt(true)}><Icon name="sparkles" size={16} />AI 出题</button>
      {/if}
      {#if generating}<button type="button" class="btn btn-sm btn-ghost" onclick={() => generation?.abort()}><Icon name="stop" size={16} />停止出题</button>{/if}
      <span class="v-hint">换一题使用内置原创题，AI 出题会参考以往错因。</span>
    {/if}
  </div>
  <div class="v-form-grid top">
    <label class="v-field">级别
      <select disabled={generating} bind:value={level} onchange={() => void handleLevelChange()}>
        <option value="cet4">四级</option>
        <option value="cet6">六级</option>
      </select>
    </label>
    <div class="v-field wide" data-voice-scope>
      <div class="field-head">
        <label for="writing-prompt">{kind === 'cet_writing' ? '作文题目' : '题目说明（可不填）'}</label>
        <div class="field-tools">
          <ImageTextImport
            label="传图识字"
            hint={kind === 'cet_writing' ? '英语作文题目' : '翻译题说明'}
            title="上传题目照片，识别文字后填入题目"
            disabled={generating || grading || ocrBusy}
            onBusyChange={(busy) => (ocrBusy = busy)}
            onText={(t) => fillPromptFromImage(t)}
          />
          <VoiceInputButton
            language="zh"
            disabled={generating}
            title="语音输入题目"
            onText={(t) => void insertDictatedText(promptEl, prompt, (v) => (prompt = v), t)}
          />
        </div>
      </div>
      {#if promptTitle}<strong>{promptTitle}</strong>{/if}
      <textarea id="writing-prompt" bind:this={promptEl} oninput={() => promptTitle = ''} onkeydown={(e) => triggerVoiceShortcut(e, promptEl)} rows={kind === 'cet_writing' ? 4 : 2} disabled={generating} bind:value={prompt} placeholder={kind === 'cet_writing' ? '粘贴真题或自拟题目' : '比如：2023 年 6 月六级翻译 · 中国茶文化'}></textarea>
    </div>
  </div>
  {#if kind === 'cet_writing' && promptSource === 'article' && targetWords.length > 0}
    <div class="target-words">
      <span class="v-hint">题目要求用上的收藏词</span>
      {#each targetWords as w (w)}<span class="word-chip">{w}</span>{/each}
    </div>
  {/if}
  {#if kind === 'zh_to_en'}
    <div class="v-field" data-voice-scope>
      <div class="field-head">
        <label for="writing-source">中文原文</label>
        <div class="field-tools">
          <ImageTextImport
            label="传图识字"
            hint="待翻译的中文原文"
            title="上传中文原文照片，识别文字后填入原文"
            disabled={generating || grading || ocrBusy}
            onBusyChange={(busy) => (ocrBusy = busy)}
            onText={(t) => fillSourceFromImage(t)}
          />
          <VoiceInputButton
            language="zh"
            disabled={generating}
            title="语音输入中文原文"
            onText={(t) => void insertDictatedText(sourceEl, source, (v) => (source = v), t)}
          />
        </div>
      </div>
      {#if promptSource === 'article'}<span class="src-tag">来自文章</span>{/if}
      <textarea id="writing-source" bind:this={sourceEl} onkeydown={(e) => triggerVoiceShortcut(e, sourceEl)} disabled={generating} bind:value={source} rows="5" placeholder="粘贴要翻译的中文段落"></textarea>
    </div>
  {/if}
  <div class="v-field" data-voice-scope>
    <div class="field-head">
      <label for="writing-essay">{kind === 'cet_writing' ? '我的作文' : '我的译文'}</label>
      <div class="field-tools">
        <ImageTextImport
          label="传图填{kind === 'cet_writing' ? '作文' : '译文'}"
          hint={kind === 'cet_writing' ? '学生手写的英语作文' : '学生手写的英语译文'}
          title="上传手写作答照片，识别文字后填入作答"
          disabled={generating || grading || ocrBusy}
          onBusyChange={(busy) => (ocrBusy = busy)}
          onText={(t) => fillTextFromImage(t, false)}
        />
        <ImageTextImport
          label={kind === 'cet_writing' ? '传图批改' : '传图判分'}
          busyLabel="识别并批改中…"
          successLabel={kind === 'cet_writing' ? '已识别并批改' : '已识别并判分'}
          hint={kind === 'cet_writing' ? '学生手写的英语作文' : '学生手写的英语译文'}
          title="上传手写作答照片，识别文字后直接批改"
          disabled={generating || grading || ocrBusy}
          primary
          onBusyChange={(busy) => (ocrBusy = busy)}
          onText={(t) => fillTextFromImage(t, true)}
        />
        <VoiceInputButton
          language="en"
          disabled={generating}
          title={kind === 'cet_writing' ? '语音输入作文' : '语音输入译文'}
          onText={(t) => void insertDictatedText(essayEl, text, (v) => (text = v), t)}
        />
      </div>
    </div>
    <textarea id="writing-essay" bind:this={essayEl} onkeydown={(e) => triggerVoiceShortcut(e, essayEl)} disabled={generating} class="essay" bind:value={text} rows="10" placeholder="先自己写完，再交给 AI 看"></textarea>
  </div>
  <div class="v-actions">
    <button type="button" class="btn btn-primary" disabled={generating || grading || ocrBusy || !text.trim()} onclick={grade}>
      <Icon name="pen" size={15} />{grading ? '批改中…' : '批改'}
    </button>
    {#if grading}<button type="button" class="btn btn-sm" onclick={() => abort?.abort()}>停止</button>{/if}
    <span class="v-hint">{words} 词{target ? ` · 建议 ${target}` : ''}</span>
    {#if !aiReady()}<button type="button" class="btn btn-sm btn-ghost" onclick={onGoSettings}><Icon name="settings" size={16} />去设置</button>{/if}
  </div>
  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}

  {#if result}
    <section class="v-section result">
      <h2 class="v-section-title">
        批改结果
        {#if result.score !== undefined}<span class="score">{result.score}<small>/15</small></span>{/if}
      </h2>
      {#if kind === 'zh_to_en' && reference}
        <div class="reference-box">
          <strong>原文是这样写的</strong>
          <p class="reference-text">{reference}</p>
          <span class="v-hint">参考译法只是一种写法，不要求逐字一致。</span>
        </div>
      {/if}
      {#if result.issues.length === 0}
        <p class="v-hint">没有挑出明显的问题。</p>
      {:else}
        <ul class="v-list">
          {#each result.issues as issue, i (i)}
            <li class="issue">
              <span class="v-chip" class:is-warn={issue.kind === 'chinglish'}>{ISSUE_LABEL[issue.kind]}</span>
              <div class="issue-body">
                <p class="excerpt"><del>{issue.excerpt}</del> → <ins>{issue.suggestion}</ins></p>
                <p class="v-hint">{issue.explanation}</p>
              </div>
            </li>
          {/each}
        </ul>
      {/if}
      {#if result.improved && result.improved !== result.text}
        <details class="improved">
          <summary>参考改写</summary>
          <p>{result.improved}</p>
        </details>
      {/if}
      {#if result.expressions.length > 0}
        <h3 class="v-section-title sub">值得记住的表达</h3>
        <div class="exprs">
          {#each result.expressions as expr (expr)}
            <span class="expr">
              {expr}
              <button type="button" class="link-btn" disabled={savedExpr.has(expr)} onclick={() => keep(expr)}>
                {savedExpr.has(expr) ? '已存' : '存入表达库'}
              </button>
            </span>
          {/each}
        </div>
      {/if}
    </section>
  {/if}

  {#if profile && profile.attempts >= 3 && topKinds.length > 0}
    <section class="v-section">
      <h2 class="v-section-title">我的错误画像 <small>来自 {profile.attempts} 次批改</small></h2>
      <p class="kinds">
        {#each topKinds as [k, n] (k)}<span>{ISSUE_LABEL[k]} <b>{n}</b></span>{/each}
      </p>
      {#if profile.recurring.length > 0}
        <ul class="recurring">
          {#each profile.recurring.slice(0, 6) as r (r.pattern)}
            <li><span class="v-chip">{ISSUE_LABEL[r.kind]}</span>{r.pattern}<span class="v-hint">出现 {r.count} 次</span></li>
          {/each}
        </ul>
      {/if}
    </section>
  {/if}

  {#if history.length > 0}
    <section class="v-section">
      <h2 class="v-section-title">以前写过的 <small>{history.length} 篇</small></h2>
      <ul class="v-list">
        {#each history.slice(0, 12) as a (a.id)}
          <li class="hist">
            <button type="button" class="v-row" disabled={generating || grading} onclick={() => reopen(a)}>
              <span class="v-row-main">
                <span class="v-row-title">{a.prompt || a.source?.slice(0, 40) || a.text.slice(0, 60)}</span>
                <span class="v-row-meta">
                  <span>{new Date(a.createdAt).toLocaleDateString('zh-CN')}</span>
                  <span>{a.level === 'cet4' ? '四级' : '六级'}</span>
                  <span>{a.issues.length} 处问题</span>
                </span>
              </span>
              {#if a.score !== undefined}<span class="v-row-aside">{a.score} 分</span>{/if}
            </button>
            <button type="button" class="icon-btn" aria-label="删除这次记录" onclick={() => deleteWritingAttempt(a.id)}><Icon name="trash" size={12} /></button>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  .writing { display: flex; flex-direction: column; gap: 14px; }
  .top { grid-template-columns: 140px minmax(0, 1fr); }
  .essay { min-height: 260px !important; font-family: var(--font-reading, 'Literata Variable', serif); font-size: 16px !important; line-height: 1.75 !important; }
  .result { margin-top: 18px; }
  .score { font-family: var(--font-display); font-size: 30px; color: var(--ink); }
  .score small { font-size: 14px; color: var(--ink-3); }
  .issue { display: flex; gap: 12px; align-items: flex-start; padding: 12px 2px; }
  .issue-body { flex: 1; min-width: 0; }
  .excerpt { margin: 0 0 4px; font-family: var(--font-reading, serif); font-size: 15px; }
  .excerpt del { color: var(--danger, #b42318); text-decoration-thickness: 1px; }
  .excerpt ins { color: var(--success, #1d6b48); text-decoration: none; font-weight: 600; }
  .issue .v-hint { margin: 0; }
  .improved summary { cursor: pointer; font-size: 13.5px; color: var(--ink-2); }
  .improved p { font-family: var(--font-reading, serif); font-size: 15px; line-height: 1.75; white-space: pre-wrap; }
  .sub { margin-top: 18px; font-size: 14px; }
  .exprs { display: flex; flex-wrap: wrap; gap: 8px 14px; }
  .expr { font-family: var(--font-reading, serif); font-size: 15px; display: inline-flex; gap: 8px; align-items: baseline; }
  .link-btn { border: 0; background: none; color: var(--green-700); font: inherit; font-size: 12px; cursor: pointer; text-decoration: underline; }
  .link-btn:disabled { color: var(--ink-3); text-decoration: none; cursor: default; }
  .kinds { display: flex; flex-wrap: wrap; gap: 6px 18px; margin: 0; font-size: 14px; color: var(--ink-2); }
  .kinds b { color: var(--ink); }
  .recurring { list-style: none; padding: 0; margin: 10px 0 0; display: flex; flex-direction: column; gap: 6px; font-size: 14px; }
  .recurring li { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; }
  .hist { display: flex; align-items: center; gap: 4px; }

  .bank-bar {
    display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
    padding: 10px 14px; border-radius: var(--radius-control, 12px);
    border: 1px dashed var(--glass-edge-hover, var(--rule));
    background: color-mix(in srgb, var(--glass-fill, var(--card)) 88%, transparent);
    font-size: 13px; color: var(--ink-2);
  }
  .target-words { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .word-chip {
    display: inline-flex; align-items: center; padding: 2px 10px; border-radius: 99px;
    background: var(--green-wash); color: var(--green-800);
    font-family: var(--font-reading, 'Literata Variable', serif); font-size: 13px; font-weight: 600;
  }
  .src-tag {
    margin-left: 7px; padding: 1px 8px; border-radius: 99px;
    background: var(--green-wash); color: var(--green-800);
    font-size: 11px; font-weight: 600; vertical-align: middle;
  }
  .reference-box {
    margin: 0 0 12px; padding: 12px 14px; border-radius: var(--radius-control, 12px);
    border: 1px dashed color-mix(in srgb, var(--color-cyan) 45%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 40%, var(--glass-fill, var(--card)));
  }
  .reference-box strong { display: block; margin-bottom: 4px; font-size: 12.5px; color: var(--green-800); }
  .reference-text {
    margin: 0 0 6px; font-family: var(--font-reading, 'Literata Variable', serif);
    font-size: 15px; line-height: 1.72; color: var(--ink); white-space: pre-line; overflow-wrap: anywhere;
  }

  .field-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
  .field-head label { font: inherit; color: inherit; }
  .field-tools { display: inline-flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap; }
  @media (max-width: 640px) { .top { grid-template-columns: minmax(0, 1fr); } }
</style>
