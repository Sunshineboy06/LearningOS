<script lang="ts">
  import { tick } from 'svelte';
  import PassagePicker from './PassagePicker.svelte';
  import ArticleSourceCard from './ArticleSourceCard.svelte';
  import {
    getArticle,
    getLastLearningLocation,
    getListeningProgress,
    listArticles,
    listSavedWords,
    LISTENING_STAGES,
    readAloud,
    recentPracticeArticles,
    recordSkillEvidence,
    setListeningStage,
    toggleHardSentence,
    translateText,
    ttsSupported,
    type Article,
    type ArticleSummary,
    type ListeningProgress,
    type ListeningStage,
    type ReadAloudController
  } from '../../lib';
  import Icon from '../Icon.svelte';
  import SynthesisWait from '../motion/SynthesisWait.svelte';
  import { pendingSummaryText } from '../motion/synthesisEta';

  interface Props {
    onOpenArticle: (id: string) => void;
  }

  let { onOpenArticle }: Props = $props();

  const STAGE_META: Record<ListeningStage, { label: string; hint: string }> = {
    blind: { label: '盲听', hint: '先不看文字，听懂大意就行。' },
    en_sub: { label: '英文字幕', hint: '对着英文再听一遍，找出没听出来的词。' },
    bilingual: { label: '双语对照', hint: '卡住的段落点「看中文」，弄清意思。' },
    intensive: { label: '逐句精听', hint: '一段一段反复听，把难句标出来。' },
    shadow: { label: '跟读复述', hint: '每段播完会停一会儿，跟着说一遍。' }
  };

  let articles = $state<ArticleSummary[]>([]);
  let recent = $state<ArticleSummary[]>([]);
  let articleId = $state('');
  let article = $state<Article | null>(null);
  let progress = $state<ListeningProgress | null>(null);
  let stage = $state<ListeningStage>('blind');
  let current = $state(-1);
  let playing = $state(false);
  let preparing = $state(false);
  let preparingText = $state('');
  let rate = $state(1);
  let translations = $state<Record<number, string>>({});
  let translating = $state<number | null>(null);
  let error = $state('');
  let controller: ReadAloudController | null = null;
  let shadowTimer: ReturnType<typeof setTimeout> | null = null;
  let listEl = $state<HTMLElement | null>(null);
  let selectEl = $state<HTMLSelectElement | null>(null);
  let resumeIndex = $state<number | null>(null);
  let autoScrolledKey = '';

  const supported = ttsSupported();

  let blocks = $derived((article?.blocks ?? []).filter((b) => b.type !== 'pre' && b.text.trim().length > 0));
  let shownInRecent = $derived(recent.some((r) => r.id === articleId));

  function filteredOriginals(a: Article): number[] {
    return a.blocks
      .map((b, i) => ({ b, i }))
      .filter((x) => x.b.type !== 'pre' && x.b.text.trim().length > 0)
      .map((x) => x.i);
  }

  /** Where the reader left off: the last read paragraph (or the nearest earlier one). */
  function computeResumeIndex(a: Article): number | null {
    const origs = filteredOriginals(a);
    if (origs.length === 0) return null;
    let read: number[] = [];
    try {
      const raw = localStorage.getItem(`lo.readBlocks.${a.id}`);
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed)) {
        read = parsed.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < a.blocks.length);
      }
    } catch {
      // Ignore storage errors
    }
    if (read.length > 0) {
      const maxRead = Math.max(...read);
      let hit = -1;
      for (let i = 0; i < origs.length; i++) {
        if (origs[i] <= maxRead) hit = i;
        else break;
      }
      if (hit >= 0) return hit;
    }
    const loc = getLastLearningLocation();
    if (loc && loc.articleId === a.id) {
      if (typeof loc.scrollProgress === 'number' && loc.scrollProgress > 0) {
        return Math.max(0, Math.min(origs.length - 1, Math.round(loc.scrollProgress * (origs.length - 1))));
      }
      if (loc.page && a.pageCount && a.pageCount > 1) {
        return Math.max(0, Math.min(origs.length - 1, Math.round(((loc.page - 1) / a.pageCount) * origs.length)));
      }
    }
    if (a.progress > 0) {
      return Math.max(0, Math.min(origs.length - 1, Math.round(a.progress * (origs.length - 1))));
    }
    return null;
  }

  // Listening evidence comes only from the learner's own "heard it / missed it" answer on a
  // paragraph that was actually played. Switching stages, playing or marking hard sentences
  // never counts as a correct answer.
  let formToWord = $state<Map<string, string>>(new Map());
  let played = $state<Set<number>>(new Set());
  let judged = $state<Record<string, boolean>>({});

  function savedWordsIn(text: string): string[] {
    const out: string[] = [];
    for (const token of text.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) ?? []) {
      const word = formToWord.get(token);
      if (word && !out.includes(word)) out.push(word);
    }
    return out;
  }

  async function judge(i: number, word: string, heard: boolean) {
    const key = `${i}:${word}`;
    if (key in judged) return;
    judged = { ...judged, [key]: heard };
    try {
      await recordSkillEvidence(word, 'listen', heard);
    } catch (e) {
      const { [key]: _drop, ...rest } = judged;
      judged = rest;
      error = e instanceof Error ? e.message : '记录失败';
    }
  }

  async function loadList() {
    const [list, words, recentList] = await Promise.all([
      listArticles(),
      listSavedWords(),
      recentPracticeArticles(5).catch(() => [] as ArticleSummary[])
    ]);
    articles = list.filter(a => a.role === 'english-reading' && a.readability === 'ok');
    recent = recentList.filter(r => articles.some(a => a.id === r.id));
    if (!articleId) {
      // Default to the most recently read English article; otherwise keep the old first-article behaviour.
      articleId = recent[0]?.id ?? articles[0]?.id ?? '';
    }
    const map = new Map<string, string>();
    for (const w of words) {
      map.set(w.word.toLowerCase(), w.word);
      for (const form of w.entry.forms) map.set(form.toLowerCase(), w.word);
    }
    formToWord = map;
  }

  $effect(() => {
    void loadList();
    return () => stop();
  });

  $effect(() => {
    const id = articleId;
    stop();
    translations = {};
    played = new Set();
    judged = {};
    if (!id) {
      article = null;
      resumeIndex = null;
      return;
    }
    void Promise.all([getArticle(id), getListeningProgress(id)]).then(([a, p]) => {
      if (id !== articleId) return;
      article = a ?? null;
      progress = p;
      stage = p.stage;
      resumeIndex = article ? computeResumeIndex(article) : null;
      current = resumeIndex ?? -1;
      autoScrolledKey = '';
    });
  });

  // Locate the paragraph the reader left off at when the text is visible.
  $effect(() => {
    if (!article || resumeIndex === null || stage === 'blind') return;
    const key = `${article.id}:${resumeIndex}`;
    if (autoScrolledKey === key) return;
    autoScrolledKey = key;
    void tick().then(() => {
      listEl?.querySelector<HTMLElement>(`[data-block="${resumeIndex}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  });

  async function startFromLastRead() {
    if (resumeIndex === null) return;
    stop();
    if (stage === 'blind') await goStage('en_sub');
    current = resumeIndex;
    await tick();
    listEl?.querySelector<HTMLElement>(`[data-block="${resumeIndex}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function stop() {
    controller?.stop();
    controller = null;
    if (shadowTimer) clearTimeout(shadowTimer);
    shadowTimer = null;
    playing = false;
    preparing = false;
  }

  function playFrom(index: number, single = false) {
    stop();
    if (!blocks.length) return;
    playing = true;
    preparing = true;
    current = index;
    const list = single ? [blocks[index]] : blocks.slice(index);
    preparingText = pendingSummaryText(list.map((block) => block.text));
    controller = readAloud(list, 0, {
      onStart: () => {
        preparing = false;
      },
      onBlock: (i) => {
        current = index + i;
        if (!played.has(current)) played = new Set([...played, current]);
      },
      onEnd: () => {
        playing = false;
        preparing = false;
        if (stage === 'shadow' && single && index + 1 < blocks.length) {
          // Pause roughly as long as the paragraph took, so there is time to repeat it aloud.
          const pause = Math.min(20000, 1200 + blocks[index].text.split(/\s+/).length * 420);
          shadowTimer = setTimeout(() => playFrom(index + 1, true), pause);
        }
      },
      onError: (message) => {
        playing = false;
        preparing = false;
        error = message;
      }
    }, rate);
  }

  function play() {
    if (playing) {
      stop();
      return;
    }
    const start = current >= 0 && current < blocks.length ? current : 0;
    playFrom(start, stage === 'shadow');
  }

  async function translate(i: number) {
    if (translations[i] || translating !== null) return;
    translating = i;
    try {
      const r = await translateText(blocks[i].text);
      translations = { ...translations, [i]: r.text };
    } catch (e) {
      error = e instanceof Error ? e.message : '翻译失败';
    } finally {
      translating = null;
    }
  }

  async function goStage(next: ListeningStage) {
    stop();
    current = -1;
    stage = next;
    if (articleId) progress = await setListeningStage(articleId, next);
  }

  async function finishStage() {
    const idx = LISTENING_STAGES.indexOf(stage);
    const next = LISTENING_STAGES[Math.min(idx + 1, LISTENING_STAGES.length - 1)];
    await goStage(next);
  }

  async function markHard(i: number) {
    if (articleId) progress = await toggleHardSentence(articleId, i);
  }

  let showText = $derived(stage !== 'blind');
</script>

{#if !supported}
  <p class="alert alert-error">这个浏览器不支持朗读。换 Edge 或 Chrome，或者在设置里装好本地英语语音包。</p>
{/if}

<div class="listening">
  {#if recent.length > 0 && shownInRecent}
    <ArticleSourceCard
      articles={recent}
      selectedId={articleId}
      hint="默认打开最近读过的那篇；也可以换成最近 5 篇里的另一篇。"
      meta={resumeIndex !== null && article ? `上次停在 第 ${resumeIndex + 1} 段` : ''}
      badge="最近读过"
      disabled={playing}
      onSelect={async (id) => { await loadList(); articleId = id; }}
      primaryLabel={resumeIndex !== null ? '从读到的位置开始' : ''}
      onPrimary={() => void startFromLastRead()}
      secondaryLabel="浏览全部文章"
      onSecondary={() => selectEl?.focus()}
    />
  {/if}
  <PassagePicker select={async id => { await loadList(); articleId = id;  }} />
  <div class="pick">
    <select class="v-input" bind:this={selectEl} bind:value={articleId} aria-label="选择文章">
      {#if articles.length === 0}<option value="">书架里还没有英文文章</option>{/if}
      {#each articles as a (a.id)}<option value={a.id}>{a.title}</option>{/each}
    </select>
    {#if article}<button type="button" class="btn btn-sm btn-ghost" onclick={() => onOpenArticle(article!.id)}><Icon name="library" size={16} />在阅读器里打开</button>{/if}
  </div>

  <ol class="ladder" aria-label="精听阶梯">
    {#each LISTENING_STAGES as s, i (s)}
      <li>
        <button type="button" class="rung" class:is-current={s === stage} class:is-done={progress?.completed.includes(s)} onclick={() => goStage(s)}>
          <span class="n">{i + 1}</span>{STAGE_META[s].label}
        </button>
      </li>
    {/each}
  </ol>
  <p class="v-hint">{STAGE_META[stage].hint} 同一篇文章今天读、明天听、后天复述。</p>

  {#if article}
    <div class="player">
      <button type="button" class="btn btn-primary" disabled={!supported || blocks.length === 0} onclick={play}>
        <Icon name={playing && !preparing ? 'pause' : 'play'} size={14} />{preparing ? '合成中…' : playing ? '暂停' : current >= 0 ? '继续' : '开始播放'}
      </button>
      <label class="rate">语速
        <select class="v-input" bind:value={rate}>
          <option value={0.75}>0.75×</option><option value={0.9}>0.9×</option><option value={1}>1×</option><option value={1.15}>1.15×</option>
        </select>
      </label>
      <span class="v-hint">{current >= 0 ? `第 ${current + 1} / ${blocks.length} 段` : `${blocks.length} 段`}</span>
      {#if preparing}<SynthesisWait text={preparingText} rate={rate} />{/if}
      <span class="spacer"></span>
      {#if stage !== 'shadow'}
        <button type="button" class="btn btn-sm" onclick={finishStage}><Icon name="check" size={13} />这一步完成了</button>
      {:else}
        <button type="button" class="btn btn-sm" onclick={() => goStage('shadow')}><Icon name="rotate" size={16} />再练一遍</button>
      {/if}
    </div>
    {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}

    {#if showText}
      <ol class="text" bind:this={listEl}>
        {#each blocks as b, i (i)}
          <li data-block={i} class:is-current={i === current} class:is-hard={progress?.hardSentences.includes(i)}>
            <p class="en">{b.text}</p>
            {#if translations[i]}<p class="zh">{translations[i]}</p>{/if}
            <div class="row-tools">
              {#if stage === 'intensive' || stage === 'shadow'}
                <button type="button" class="link-btn" onclick={() => playFrom(i, true)}><Icon name="play" size={10} />听这段</button>
              {:else}
                <button type="button" class="link-btn" onclick={() => playFrom(i)}>从这里播</button>
              {/if}
              {#if stage === 'bilingual' || stage === 'intensive'}
                <button type="button" class="link-btn" disabled={translating === i} onclick={() => translate(i)}>
                  {translating === i ? '翻译中…' : '看中文'}
                </button>
              {/if}
              {#if stage === 'intensive'}
                <button type="button" class="link-btn" onclick={() => markHard(i)}>{progress?.hardSentences.includes(i) ? '取消难句' : '标为难句'}</button>
              {/if}
            </div>
            {#if played.has(i)}
              {@const words = savedWordsIn(b.text)}
              {#if words.length > 0}
                <div class="heard" role="group" aria-label="这段里的收藏词听出来了吗">
                  <span class="v-hint">这段里的收藏词，刚才听出来了吗？</span>
                  {#each words as w (w)}
                    {@const key = `${i}:${w}`}
                    <span class="heard-word">
                      <b>{w}</b>
                      {#if key in judged}
                        <span class="v-chip" class:is-ok={judged[key]} class:is-warn={!judged[key]}>{judged[key] ? '听出了' : '没听出'}</span>
                      {:else}
                        <button type="button" class="link-btn" onclick={() => judge(i, w, true)}>听出了</button>
                        <button type="button" class="link-btn" onclick={() => judge(i, w, false)}>没听出</button>
                      {/if}
                    </span>
                  {/each}
                </div>
              {/if}
            {/if}
          </li>
        {/each}
      </ol>
    {:else}
      <div class="blind" aria-live="polite">
        <span class="dots">{#each blocks as _, i (i)}<i class:on={i <= current}></i>{/each}</span>
        <p class="v-hint">文字先藏起来。听完一遍，说说大概讲了什么，再进入下一步。</p>
      </div>
    {/if}
  {/if}
</div>

<style>
  .listening { display: flex; flex-direction: column; gap: 14px; }
  .pick { display: flex; gap: 8px; align-items: center; }
  .pick .v-input { max-width: 520px; }
  .ladder { list-style: none; display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; }
  .rung { display: inline-flex; align-items: center; gap: 8px; padding: 7px 12px; border-radius: 99px; border: 1px solid var(--rule);
    background: transparent; color: var(--ink-2); font: inherit; font-size: 13.5px; font-weight: 600; cursor: pointer; }
  .rung .n { width: 20px; height: 20px; display: grid; place-items: center; border-radius: 50%; font-size: 11.5px; background: var(--paper-2); border: 1px solid var(--rule); }
  .rung.is-done .n { background: var(--success, #2ba882); color: #fff; border-color: transparent; }
  .rung.is-current { border-color: var(--ink); color: var(--ink); background: var(--paper-2); }
  .player { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; position: sticky; top: var(--titlebar-h, 0px); z-index: 2; padding: 10px 0; background: var(--paper, #edf3f9); }
  .rate { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: var(--ink-2); }
  .rate .v-input { width: auto; padding: 4px 8px; }
  .spacer { flex: 1; }
  .text { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .text li { padding: 10px 12px; border-radius: 10px; border-left: 3px solid transparent; }
  .text li.is-current { background: var(--paper-2); border-left-color: var(--color-cyan); }
  .text li.is-hard { border-left-color: var(--phase-sunset-accent, #d9705a); }
  .en { margin: 0; font-family: var(--font-reading, 'Literata Variable', serif); font-size: 17px; line-height: 1.75; color: var(--ink); }
  .zh { margin: 6px 0 0; font-size: 14.5px; line-height: 1.7; color: var(--ink-2); }
  .row-tools { display: flex; gap: 14px; margin-top: 4px; }
  .link-btn { display: inline-flex; align-items: center; gap: 4px; border: 0; background: none; padding: 0; color: var(--ink-3); font: inherit; font-size: 12.5px; cursor: pointer; }
  .link-btn:hover { color: var(--green-700); }
  .heard { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 14px; margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--rule); font-size: 13px; }
  .heard-word { display: inline-flex; align-items: baseline; gap: 6px; }
  .heard-word b { font-family: var(--font-reading, serif); font-weight: 600; color: var(--ink); }
  .blind { padding: 40px 10px; text-align: center; }
  .dots { display: inline-flex; flex-wrap: wrap; gap: 5px; max-width: 560px; justify-content: center; }
  .dots i { width: 9px; height: 9px; border-radius: 50%; background: var(--rule); }
  .dots i.on { background: var(--color-cyan); }
</style>
