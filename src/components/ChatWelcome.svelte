<script module lang="ts">
  import {
    classifyMaterial,
    type Article,
    type Block,
    type MaterialRole
  } from '../lib';

  export type WelcomeKind = 'reader' | 'free' | 'lesson' | 'exam';
  export type QuickGroup = 'exam' | 'textbook' | 'article' | 'free';

  export interface WelcomeSpec {
    kind: WelcomeKind;
    /** Material, lesson or exam name shown in the opening line. */
    title?: string;
    /** 1-based page number for the reader. */
    page?: number;
    materialGroup?: QuickGroup;
  }

  /** Quick questions per material type. Exact wording agreed with the user. */
  export const QUICK_QUESTIONS: Record<QuickGroup, string[]> = {
    exam: ['带我做第一题', '这页考什么', '先讲讲考点'],
    textbook: ['这页讲了什么', '帮我出两道题'],
    article: ['这段在说什么', '挑几个生词讲讲'],
    free: ['随便问问']
  };

  const NICKNAME_KEY = 'lo.nickname';

  /** Reads lo.nickname directly (0.3 does not depend on the settings helper). */
  export function readNickname(): string {
    try {
      return Array.from((localStorage.getItem(NICKNAME_KEY) ?? '').trim()).slice(0, 12).join('');
    } catch {
      return '';
    }
  }

  function sampleFromBlocks(blocks?: Block[]): string {
    let text = '';
    for (const block of blocks ?? []) {
      const part = block.text?.trim();
      if (part) text += part.slice(0, 1500) + '\n';
      if (text.length >= 1500) break;
    }
    return text.slice(0, 1500);
  }

  /**
   * Maps a material to one of the quick-question groups using its own material type field.
   * Unknown types fall back to the textbook/notes group.
   */
  export function quickGroupForArticle(
    article: Pick<Article, 'kind' | 'spaceId' | 'sourceType' | 'title' | 'roleOverride'> & {
      role?: MaterialRole;
      sample?: string;
      blocks?: Block[];
    }
  ): QuickGroup {
    const type = article.sourceType;
    if (type === 'exercise') return 'exam';
    if (type === 'article') return 'article';
    if (type === 'textbook' || type === 'slides' || type === 'notes' || type === 'other') return 'textbook';
    if (article.role === 'english-reading') return 'article';
    if (article.role === 'course-material') return 'textbook';
    if (article.kind === 'web' || article.kind === 'sample') return 'article';
    const sample = article.sample ?? sampleFromBlocks(article.blocks);
    if (sample && classifyMaterial({ ...article, sample }) === 'english-reading') return 'article';
    return 'textbook';
  }

  const READER_INVITES: Record<QuickGroup, string[]> = {
    exam: [
      '想从哪道题开始？Ice 陪你一道一道拆。',
      '要我带你先看考点，还是直接做第一题？',
      '哪道题卡住了？发我看看。'
    ],
    textbook: [
      '哪里没看懂，或者要我先讲讲这页？',
      '想让我先讲这一页，还是出两道题试试？',
      '有不懂的概念随时问 Ice。'
    ],
    article: [
      '哪句读着别扭，或者想挑几个生词讲讲？',
      '要我帮你顺一遍这段在说什么吗？',
      '有生词或长句随时问 Ice。'
    ],
    free: ['想聊什么、想做什么都可以，直接告诉 Ice。', '想到什么就问，不用拘束。', '随便聊聊也行，Ice 在听。']
  };

  const FREE_PATTERNS = [
    '我是 Ice，你的 Learning OS 个人管家。现在是自由问答，想聊什么、想做什么，直接说。',
    'Ice 在。自由问答时间，学习上的事、页面里的事，都可以交给我。',
    '自由问答模式，想到什么就问 Ice，或直接让我帮你处理学习任务。'
  ];

  const LESSON_PATTERNS = [
    '在学《{title}》呀，这一讲哪里没跟上？Ice 帮你补。',
    '《{title}》的课堂 Ice 在这儿，有不懂的直接问。',
    '这节《{title}》听下来怎么样？没跟上的地方交给 Ice。'
  ];

  const LESSON_FALLBACK = [
    '这一讲哪里没跟上？直接问 Ice。',
    '课堂 Ice 在这儿，有不懂的直接问。',
    '没跟上的地方 Ice 帮你补。'
  ];

  const EXAM_PATTERNS = [
    '在准备「{title}」呀，想先梳理考点还是先做诊断？Ice 陪你。',
    '「{title}」的备考 Ice 在这儿，哪块没底就问我。',
    '备考「{title}」，考点、错题、范围都可以交给 Ice。'
  ];

  const EXAM_FALLBACK = [
    '想先梳理考点还是先做诊断？Ice 陪你。',
    '备考 Ice 在这儿，哪块没底就问我。',
    '考点、错题、范围都可以交给 Ice。'
  ];

  function hashSeed(input: string): number {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  /** Stable variant for a scene so the sentence does not change while the page number changes. */
  export function variantFor(spec: WelcomeSpec, seed: number): number {
    return hashSeed(`${spec.kind}|${spec.materialGroup ?? ''}|${seed}`);
  }

  export function questionsFor(spec: WelcomeSpec): string[] {
    if (spec.kind === 'free') return QUICK_QUESTIONS.free;
    if (spec.kind === 'exam') return QUICK_QUESTIONS.exam;
    if (spec.kind === 'lesson') return QUICK_QUESTIONS.textbook;
    return QUICK_QUESTIONS[spec.materialGroup ?? 'textbook'];
  }

  export function buildWelcomeText(spec: WelcomeSpec, nickname: string, variant: number): string {
    const prefix = nickname ? `${nickname}，` : '';
    const title = (spec.title ?? '').trim();
    let body = '';

    if (spec.kind === 'free') {
      body = FREE_PATTERNS[variant % FREE_PATTERNS.length];
    } else if (spec.kind === 'lesson') {
      if (title) {
        body = LESSON_PATTERNS[variant % LESSON_PATTERNS.length].replace('{title}', title);
      } else {
        body = LESSON_FALLBACK[variant % LESSON_FALLBACK.length];
      }
    } else if (spec.kind === 'exam') {
      if (title) {
        body = EXAM_PATTERNS[variant % EXAM_PATTERNS.length].replace('{title}', title);
      } else {
        body = EXAM_FALLBACK[variant % EXAM_FALLBACK.length];
      }
    } else {
      const group = spec.materialGroup ?? 'textbook';
      const invites = READER_INVITES[group];
      const invite = invites[variant % invites.length];
      const page = spec.page && spec.page > 0 ? spec.page : undefined;
      if (title) {
        const where = page !== undefined ? `《${title}》第 ${page} 页` : `《${title}》`;
        body = `在看${where}呀。${invite}`;
      } else {
        const where = page !== undefined ? `这份材料第 ${page} 页` : '这份材料';
        body = `在看${where}呀。${invite}`;
      }
    }

    return `${prefix}${body}`;
  }
</script>

<script lang="ts">
  import { BlurText } from './motion';

  interface Props {
    spec: WelcomeSpec;
    /** Small role label above the bubble, matching each panel (Ice by default, or Coach when passed). */
    speaker?: string;
    disabled?: boolean;
    onAsk: (question: string) => void;
  }

  let { spec, speaker = 'Ice', disabled = false, onAsk }: Props = $props();

  // One random seed per mounted welcome; the variant stays put when only the page/title updates.
  const seed = Math.floor(Math.random() * 100000);
  let variant = $derived(variantFor(spec, seed));
  let text = $derived(buildWelcomeText(spec, readNickname(), variant));
  let questions = $derived(questionsFor(spec));
  let chars = $derived(Array.from(text));
</script>

<section class="welcome" aria-label="开场白">
  {#if speaker}
    <div class="welcome-role"><BlurText text={speaker} delay={20} duration={220} /></div>
  {/if}
  <div class="welcome-bubble" role="note" aria-label={text}>
    <span class="welcome-text" aria-hidden="true">{#each chars as ch, i (i)}<span class="tw-char" style={`animation-delay: ${Math.min(i * 14, 600)}ms`}>{ch}</span>{/each}</span>
  </div>
  {#if questions.length > 0}
    <div class="welcome-chips" role="group" aria-label="快捷提问">
      {#each questions as question (question)}
        <button type="button" class="welcome-chip" {disabled} onclick={() => onAsk(question)}>
          {question}
        </button>
      {/each}
    </div>
  {/if}
</section>

<style>
  .welcome {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    min-width: 0;
  }

  .welcome-role {
    padding: 0 2px;
    font-size: 11px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .welcome-bubble {
    max-width: 100%;
    padding: 9px 12px;
    border-radius: 12px;
    border-bottom-left-radius: 4px;
    background: var(--paper-2);
    color: var(--ink);
    font-size: 13.5px;
    line-height: 1.55;
    word-break: break-word;
  }

  .welcome-text {
    white-space: pre-wrap;
  }

  .tw-char {
    animation: welcome-char 0.18s ease forwards;
    opacity: 0;
  }

  @keyframes welcome-char {
    to {
      opacity: 1;
    }
  }

  .welcome-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 2px;
  }

  /* Same capsule look as the material / model chips in the composer. */
  .welcome-chip {
    display: inline-flex;
    align-items: center;
    height: 28px;
    padding: 0 11px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    cursor: pointer;
    transition:
      background-color var(--duration-fast) ease,
      color var(--duration-fast) ease,
      border-color var(--duration-fast) ease;
  }

  .welcome-chip:hover:not(:disabled) {
    border-color: var(--rule-strong, var(--rule));
    background: var(--green-wash);
    color: var(--green-700);
  }

  .welcome-chip:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: 1px;
  }

  .welcome-chip:disabled {
    opacity: 0.55;
    cursor: default;
  }

  @media (prefers-reduced-motion: reduce) {
    .tw-char {
      animation: none;
      opacity: 1;
    }
  }
</style>
