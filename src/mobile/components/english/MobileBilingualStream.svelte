<script module lang="ts">
  export interface BilingualPair {
    en: string;
    zh: string;
  }

  export interface SplitBilingualOptions {
    maxEnChars?: number;
    maxZhChars?: number;
    maxSentences?: number;
  }

  const DEFAULT_MAX_EN_CHARS = 220;
  const DEFAULT_MAX_ZH_CHARS = 140;
  const DEFAULT_MAX_SENTENCES = 3;

  function normalizeText(text: string): string {
    return String(text ?? '')
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .trim();
  }

  function splitParagraphs(text: string): string[] {
    const normalized = normalizeText(text);
    if (!normalized) return [];
    const byBlank = normalized
      .split(/\n\s*\n/)
      .map((part) => part.replace(/\s*\n\s*/g, ' ').trim())
      .filter(Boolean);
    if (byBlank.length > 1) return byBlank;
    return normalized
      .split(/\n+/)
      .map((part) => part.trim())
      .filter(Boolean);
  }

  function joinUnits(units: string[], lang: 'en' | 'zh'): string {
    return lang === 'en' ? units.join(' ') : units.join('');
  }

  function splitLongClause(clause: string, maxChars: number, lang: 'en' | 'zh'): string[] {
    if (clause.length <= maxChars) return [clause];
    const out: string[] = [];
    if (lang === 'en') {
      let buffer = '';
      for (const word of clause.split(/\s+/).filter(Boolean)) {
        if (word.length > maxChars) {
          if (buffer) {
            out.push(buffer);
            buffer = '';
          }
          for (let i = 0; i < word.length; i += maxChars) {
            out.push(word.slice(i, i + maxChars));
          }
          continue;
        }
        if (buffer && buffer.length + 1 + word.length > maxChars) {
          out.push(buffer);
          buffer = word;
        } else {
          buffer = buffer ? `${buffer} ${word}` : word;
        }
      }
      if (buffer) out.push(buffer);
      return out;
    }
    for (let i = 0; i < clause.length; i += maxChars) {
      out.push(clause.slice(i, i + maxChars));
    }
    return out;
  }

  function splitSentenceUnits(paragraph: string, maxChars: number, lang: 'en' | 'zh'): string[] {
    const clean = paragraph.replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    const matches = clean.match(/[^.!?。！？]+(?:[.!?。！？]+["'”’)\]]*|$)/g) ?? [clean];
    const sentences = matches.map((item) => item.trim()).filter(Boolean);
    const units: string[] = [];
    for (const sentence of sentences) {
      if (sentence.length <= maxChars) {
        units.push(sentence);
        continue;
      }
      const clauseMatches = sentence.match(/[^,;:，；：]+(?:[,;:，；：]+|$)/g) ?? [sentence];
      const clauses = clauseMatches.map((item) => item.trim()).filter(Boolean);
      let buffer: string[] = [];
      let bufferChars = 0;
      for (const clause of clauses) {
        for (const piece of splitLongClause(clause, maxChars, lang)) {
          const sep = lang === 'en' && buffer.length > 0 ? 1 : 0;
          if (buffer.length > 0 && bufferChars + sep + piece.length > maxChars) {
            units.push(joinUnits(buffer, lang));
            buffer = [];
            bufferChars = 0;
          }
          buffer.push(piece);
          bufferChars =
            buffer.length === 1
              ? piece.length
              : bufferChars + (lang === 'en' ? 1 : 0) + piece.length;
        }
      }
      if (buffer.length > 0) units.push(joinUnits(buffer, lang));
    }
    return units;
  }

  function groupUnits(
    units: string[],
    maxChars: number,
    maxSentenceCount: number,
    lang: 'en' | 'zh'
  ): string[] {
    const groups: string[] = [];
    let buffer: string[] = [];
    let bufferChars = 0;
    for (const unit of units) {
      const sep = lang === 'en' && buffer.length > 0 ? 1 : 0;
      const nextChars = bufferChars + sep + unit.length;
      if (buffer.length > 0 && (buffer.length >= maxSentenceCount || nextChars > maxChars)) {
        groups.push(joinUnits(buffer, lang));
        buffer = [];
        bufferChars = 0;
      }
      buffer.push(unit);
      bufferChars =
        buffer.length === 1
          ? unit.length
          : bufferChars + (lang === 'en' ? 1 : 0) + unit.length;
    }
    if (buffer.length > 0) groups.push(joinUnits(buffer, lang));
    return groups;
  }

  function alignEqualUnits(
    enUnits: string[],
    zhUnits: string[],
    maxEn: number,
    maxZh: number,
    maxSentences: number
  ): BilingualPair[] {
    const pairs: BilingualPair[] = [];
    let enBuffer: string[] = [];
    let zhBuffer: string[] = [];
    let enChars = 0;
    let zhChars = 0;

    const flush = () => {
      if (enBuffer.length === 0 && zhBuffer.length === 0) return;
      pairs.push({ en: joinUnits(enBuffer, 'en'), zh: joinUnits(zhBuffer, 'zh') });
      enBuffer = [];
      zhBuffer = [];
      enChars = 0;
      zhChars = 0;
    };

    for (let i = 0; i < enUnits.length; i++) {
      const enAdd = enUnits[i].length + (enBuffer.length > 0 ? 1 : 0);
      const zhAdd = zhUnits[i].length;
      if (
        enBuffer.length > 0 &&
        (enBuffer.length >= maxSentences || enChars + enAdd > maxEn || zhChars + zhAdd > maxZh)
      ) {
        flush();
      }
      enBuffer.push(enUnits[i]);
      zhBuffer.push(zhUnits[i]);
      enChars += enUnits[i].length + (enBuffer.length > 1 ? 1 : 0);
      zhChars += zhUnits[i].length;
    }
    flush();
    return pairs;
  }

  function mergeIncompletePairs(pairs: BilingualPair[]): BilingualPair[] {
    if (pairs.length <= 1) return pairs;
    const hasEn = pairs.some((pair) => pair.en.trim().length > 0);
    const hasZh = pairs.some((pair) => pair.zh.trim().length > 0);
    if (!hasEn || !hasZh) return pairs;
    const out: BilingualPair[] = [];
    for (const pair of pairs) {
      const prev = out[out.length - 1];
      if (prev && (!pair.en || !prev.en || !pair.zh || !prev.zh)) {
        prev.en = [prev.en, pair.en].filter(Boolean).join(' ').trim();
        prev.zh = [prev.zh, pair.zh].filter(Boolean).join('').trim();
      } else {
        out.push({ ...pair });
      }
    }
    return out;
  }

  function alignUnequalUnits(
    enUnits: string[],
    zhUnits: string[],
    maxEn: number,
    maxZh: number,
    maxSentences: number
  ): BilingualPair[] {
    if (enUnits.length === 0) {
      return groupUnits(zhUnits, maxZh, maxSentences, 'zh').map((zh) => ({ en: '', zh }));
    }
    if (zhUnits.length === 0) {
      return groupUnits(enUnits, maxEn, maxSentences, 'en').map((en) => ({ en, zh: '' }));
    }
    const enGroups = groupUnits(enUnits, maxEn, maxSentences, 'en');
    const groupCount = enGroups.length;
    const zhCount = zhUnits.length;
    const pairs = enGroups.map((en, g) => {
      const start = Math.floor((g * zhCount) / groupCount);
      const end = Math.floor(((g + 1) * zhCount) / groupCount);
      return { en, zh: joinUnits(zhUnits.slice(start, end), 'zh') };
    });
    return mergeIncompletePairs(pairs);
  }

  function pairParagraphs(
    enRaw: string,
    zhRaw: string,
    maxEn: number,
    maxZh: number,
    maxSentences: number
  ): BilingualPair[] {
    const enUnits = splitSentenceUnits(enRaw, maxEn, 'en');
    const zhUnits = splitSentenceUnits(zhRaw, maxZh, 'zh');
    if (enUnits.length === 0 && zhUnits.length === 0) return [];
    if (enUnits.length === zhUnits.length) {
      return alignEqualUnits(enUnits, zhUnits, maxEn, maxZh, maxSentences);
    }
    return alignUnequalUnits(enUnits, zhUnits, maxEn, maxZh, maxSentences);
  }

  /**
   * 纯函数：把英文与中文按句群拆成成对的「英一段 + 中一段」，
   * 超长段落（> maxEnChars / > maxZhChars / > maxSentences 句）自动分组，
   * 确保每对中英文成对出现，无需左右双栏挤压。
   */
  export function splitBilingualPairs(
    en: string,
    zh: string,
    options: SplitBilingualOptions = {}
  ): BilingualPair[] {
    const maxEn = options.maxEnChars ?? DEFAULT_MAX_EN_CHARS;
    const maxZh = options.maxZhChars ?? DEFAULT_MAX_ZH_CHARS;
    const maxSentences = options.maxSentences ?? DEFAULT_MAX_SENTENCES;
    const enParagraphs = splitParagraphs(en);
    const zhParagraphs = splitParagraphs(zh);
    if (enParagraphs.length === 0 && zhParagraphs.length === 0) return [];
    if (enParagraphs.length > 1 && enParagraphs.length === zhParagraphs.length) {
      const pairs: BilingualPair[] = [];
      for (let i = 0; i < enParagraphs.length; i++) {
        pairs.push(
          ...pairParagraphs(enParagraphs[i], zhParagraphs[i], maxEn, maxZh, maxSentences)
        );
      }
      return pairs;
    }
    return pairParagraphs(
      enParagraphs.join(' '),
      zhParagraphs.join(''),
      maxEn,
      maxZh,
      maxSentences
    );
  }
</script>

<script lang="ts">
  import { androidBridge } from '../../bridge';

  interface Props {
    en?: string;
    zh?: string;
    pairs?: BilingualPair[];
    activeIndex?: number;
    label?: string;
    onSelectPair?: (index: number, pair: BilingualPair) => void;
  }

  let {
    en = '',
    zh = '',
    pairs: pairsProp,
    activeIndex = $bindable(-1),
    label = '逐段双语精听',
    onSelectPair
  }: Props = $props();

  let computedPairs = $derived.by<BilingualPair[]>(() => {
    if (pairsProp) return pairsProp;
    return splitBilingualPairs(en, zh);
  });

  function selectPair(i: number, pair: BilingualPair) {
    activeIndex = i;
    androidBridge.haptic('selection');
    onSelectPair?.(i, pair);
  }
</script>

<section class="m-bilingual-stream" aria-label={label}>
  {#if computedPairs.length === 0}
    <p class="m-bilingual-empty">暂无双语内容</p>
  {:else}
    {#each computedPairs as pair, i (i)}
      <button
        type="button"
        class="m-bilingual-pair m-pressable"
        class:is-active={activeIndex === i}
        aria-pressed={activeIndex === i}
        onclick={() => selectPair(i, pair)}
      >
        <span class="m-bilingual-order" aria-hidden="true">{i + 1}</span>
        <span class="m-bilingual-lines">
          <span class="m-bilingual-en" lang="en">{pair.en || '（暂无英文原文）'}</span>
          <span class="m-bilingual-zh" lang="zh-CN">{pair.zh || '（暂无中文译文）'}</span>
        </span>
      </button>
    {/each}
  {/if}
</section>

<style>
  .m-bilingual-stream {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
    width: 100%;
    max-width: var(--m-measure-prose);
    margin-inline: auto;
  }

  .m-bilingual-pair {
    display: flex;
    align-items: flex-start;
    gap: var(--m-space-2);
    width: 100%;
    padding: var(--m-space-2) var(--m-space-4);
    border: 1px solid var(--m-rule-soft);
    border-radius: var(--m-radius-md);
    background: var(--m-surface);
    box-shadow: var(--m-card-shadow);
    color: var(--m-ink);
    text-align: left;
    cursor: pointer;
  }

  .m-bilingual-pair.is-active {
    border-color: var(--m-accent-soft);
    background: var(--m-accent-wash);
  }

  .m-bilingual-order {
    flex-shrink: 0;
    width: 24px;
    height: 24px;
    margin-top: 0;
    border-radius: 50%;
    background: var(--m-surface-muted);
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .m-bilingual-pair.is-active .m-bilingual-order {
    background: var(--m-accent);
    color: var(--m-primary-fg);
  }

  .m-bilingual-lines {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
  }

  .m-bilingual-en {
    font-size: var(--m-type-body);
    line-height: 1.58;
    color: var(--m-ink);
    overflow-wrap: anywhere;
  }

  .m-bilingual-zh {
    padding-top: var(--m-space-2);
    border-top: 1px dashed var(--m-rule-soft);
    font-size: var(--m-type-body);
    line-height: 1.65;
    color: var(--m-ink-2);
    overflow-wrap: anywhere;
  }

  .m-bilingual-empty {
    margin: 0;
    padding: var(--m-space-6);
    border-radius: var(--m-radius-md);
    background: var(--m-surface-soft);
    color: var(--m-ink-3);
    text-align: center;
  }

  @media (prefers-reduced-motion: reduce) {
    .m-bilingual-pair:active {
      transform: none;
    }
  }
</style>
