<script lang="ts">
  import {
    deleteWritingAttempt, nextPracticePrompt, generatePracticePrompt,
    getEnglishErrorProfile,
    gradeWriting,
    listWritingAttempts,
    onEnglishChanged,
    saveExpression,
    type EnglishErrorProfile,
    type WritingAttempt,
    type WritingIssueKind,
    type WritingTaskKind
  } from '../../lib';
  import { aiReady } from '../aiReady';
  import Icon from '../Icon.svelte';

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
  let error = $state('');
  let result = $state<WritingAttempt | null>(null);
  let history = $state<WritingAttempt[]>([]);
  let profile = $state<EnglishErrorProfile | null>(null);
  let savedExpr = $state<Set<string>>(new Set());
  let abort: AbortController | null = null;

  let words = $derived(text.trim() ? text.trim().split(/\s+/).length : 0);
  let target = $derived(kind === 'cet_writing' ? (level === 'cet4' ? '120–180 词' : '150–200 词') : '');

  async function refresh() {
    const [h, p] = await Promise.all([listWritingAttempts(kind), getEnglishErrorProfile()]);
    history = h;
    profile = p;
  }

  $effect(() => {
    void kind;
    result = null;
    error = '';
    void refresh();
    return onEnglishChanged(() => void refresh());
  });

  let generating = $state(false);
  let generation: AbortController | null = null;
  $effect(() => () => generation?.abort());

  async function changePrompt(ai: boolean) {
    if (grading || generating) return;
    if (text.trim() && !confirm('换题会清空当前作答，继续吗？')) return;
    generating = true;
    error = '';
    const controller = generation = new AbortController();
    try {
      const task = ai
        ? await generatePracticePrompt({ kind, level, signal:controller.signal })
        : await nextPracticePrompt({ kind, level });
      if (controller.signal.aborted) return;
      promptTitle = kind === 'cet_writing' ? task.title : '';
      prompt = kind === 'cet_writing' ? task.body : task.title;
      source = kind === 'zh_to_en' ? task.body : '';
      text = '';
      result = null;
    } catch (e) {
      if (!controller.signal.aborted) error = e instanceof Error ? e.message : '出题失败，请重试。';
    } finally { generating = false; }
  }

  async function grade() {
    if (!text.trim()) return;
    if (!aiReady()) {
      error = '批改需要 AI。配置后，每次批改都会记进你的错误画像。';
      return;
    }
    grading = true;
    error = '';
    const controller = new AbortController();
    abort = controller;
    try {
      result = await gradeWriting(
        { kind, level, prompt: prompt.trim(), text: text.trim(), ...(kind === 'zh_to_en' ? { source: source.trim() } : {}) },
        controller.signal
      );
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
  <div class="v-actions">
    <button class="btn btn-sm" disabled={generating || grading} onclick={() => changePrompt(false)}>换一题</button>
    {#if aiReady()}
      <button class="btn btn-sm" disabled={generating || grading} onclick={() => changePrompt(true)}>AI 出题</button>
    {/if}
    {#if generating}<button class="btn btn-sm btn-ghost" onclick={() => generation?.abort()}>停止出题</button>{/if}
    <span class="v-hint">换一题使用内置原创题，AI 出题会参考以往错因。</span>
  </div>
  <div class="v-form-grid top">
    <label class="v-field">级别
      <select disabled={generating} bind:value={level}>
        <option value="cet4">四级</option>
        <option value="cet6">六级</option>
      </select>
    </label>
    <label class="v-field wide">{kind === 'cet_writing' ? '作文题目' : '题目说明（可不填）'}
      {#if promptTitle}<strong>{promptTitle}</strong>{/if}
      <textarea oninput={() => promptTitle = ''} rows={kind === 'cet_writing' ? 4 : 2} disabled={generating} bind:value={prompt} placeholder={kind === 'cet_writing' ? '粘贴真题或自拟题目' : '比如：2023 年 6 月六级翻译 · 中国茶文化'}></textarea>
    </label>
  </div>
  {#if kind === 'zh_to_en'}
    <label class="v-field">中文原文<textarea disabled={generating} bind:value={source} rows="5" placeholder="粘贴要翻译的中文段落"></textarea></label>
  {/if}
  <label class="v-field">
    {kind === 'cet_writing' ? '我的作文' : '我的译文'}
    <textarea disabled={generating} class="essay" bind:value={text} rows="10" placeholder="先自己写完，再交给 AI 看"></textarea>
  </label>
  <div class="v-actions">
    <button type="button" class="btn btn-primary" disabled={generating || grading || !text.trim()} onclick={grade}>
      <Icon name="pen" size={15} />{grading ? '批改中…' : '批改'}
    </button>
    {#if grading}<button type="button" class="btn btn-sm" onclick={() => abort?.abort()}>停止</button>{/if}
    <span class="v-hint">{words} 词{target ? ` · 建议 ${target}` : ''}</span>
    {#if !aiReady()}<button type="button" class="btn btn-sm btn-ghost" onclick={onGoSettings}>配置 AI</button>{/if}
  </div>
  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}

  {#if result}
    <section class="v-section result">
      <h2 class="v-section-title">
        批改结果
        {#if result.score !== undefined}<span class="score">{result.score}<small>/15</small></span>{/if}
      </h2>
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
  @media (max-width: 640px) { .top { grid-template-columns: minmax(0, 1fr); } }
</style>
