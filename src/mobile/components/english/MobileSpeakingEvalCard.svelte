<script module lang="ts">
  import type { PronunciationResult } from '../../../lib/light';

  export type SpeakingEvalMode = 'local' | 'companion' | 'unavailable';

  export interface EvalPhoneView {
    ipa: string;
    percent: number;
    omitted: boolean;
    weak: boolean;
  }

  export interface EvalWordView {
    text: string;
    percent: number;
    tone: 'good' | 'mid' | 'low';
    omitted: boolean;
    weak: boolean;
    phones: EvalPhoneView[];
  }

  export interface EvalWeakWordView {
    word: string;
    score: number;
    weakPhones: string[];
  }

  export interface SpeakingEvalSummary {
    total: number;
    accuracy?: number;
    fluency?: number;
    prosodic?: number;
    completeness?: number;
    warnings: string[];
    words: EvalWordView[];
    weakWords: EvalWeakWordView[];
    omittedWords: string[];
  }

  export const SPEAKING_EVAL_MODES: readonly SpeakingEvalMode[] = [
    'local',
    'companion',
    'unavailable'
  ];

  export const SPEAKING_EVAL_MODE_META: Record<SpeakingEvalMode, { label: string; hint: string }> = {
    local: {
      label: '本机离线 pronunciation-en',
      hint: '录音只在本机离线推理，不上传网络。'
    },
    companion: {
      label: '电脑伴侣 0 MB 代评',
      hint: '由已安装评分包的电脑伴侣代评，手机不占额外空间。'
    },
    unavailable: {
      label: '未安装兜底',
      hint: '断网且未安装评分包时不估算、不编造任何分数（J03）。'
    }
  };

  function toPercent(value: number): number {
    const pct = value <= 1 ? value * 100 : value;
    return Math.max(0, Math.min(100, Math.round(pct)));
  }

  function toneFor(percent: number): 'good' | 'mid' | 'low' {
    if (percent >= 80) return 'good';
    if (percent >= 55) return 'mid';
    return 'low';
  }

  function finiteOrUndefined(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  }

  function friendlyWarning(warning: string): string {
    const text = String(warning ?? '');
    const lower = text.toLowerCase();
    if (lower.includes('silent')) return '没有听到清晰语音，请靠近麦克风重录。';
    if (lower.includes('none of')) {
      return '没有听到清晰语音，请靠近麦克风重录（录音里没有识别到与文本对应的词）。';
    }
    if (lower.includes('too short')) return '录音太短，请完整朗读后再评测。';
    if (lower.includes('too long')) return '录音过长，请只朗读当前段落后再评测。';
    return text || '评分时出现提示，请检查录音后重试。';
  }

  /**
   * 仅基于真实 PronunciationResult 计算展示数据；无真实结果或数值非有限时返回 null，
   * 组件据此绝不渲染任何估算分数（J03）。
   */
  export function summarizePronunciation(
    result: PronunciationResult | null | undefined
  ): SpeakingEvalSummary | null {
    if (!result || typeof result !== 'object') return null;
    const scores = result.scores ?? {};
    const totalRaw = finiteOrUndefined(scores.total);
    const probRaw = finiteOrUndefined(result.prob);
    if (totalRaw === undefined && probRaw === undefined) return null;
    const total = toPercent(totalRaw !== undefined ? totalRaw : probRaw!);
    const accuracy = finiteOrUndefined(scores.accuracy);
    const fluency = finiteOrUndefined(scores.fluency);
    const prosodic = finiteOrUndefined(scores.prosodic);
    const completeness = finiteOrUndefined(result.completeness);

    const words: EvalWordView[] = [];
    const omittedWords: string[] = [];
    const weakWords: EvalWeakWordView[] = [];
    const rawWords = Array.isArray(result.words) ? result.words : [];
    for (const word of rawWords) {
      if (!word || typeof word.text !== 'string') continue;
      const wordProb = finiteOrUndefined(word.prob);
      const percent = wordProb === undefined ? 0 : toPercent(wordProb);
      const omitted = Boolean(word.omitted);
      const rawPhones = Array.isArray(word.phones) ? word.phones : [];
      const phones: EvalPhoneView[] = [];
      for (const phone of rawPhones) {
        if (!phone || typeof phone.ipa !== 'string' || phone.ipa.length === 0) continue;
        const phoneProb = finiteOrUndefined(phone.prob) ?? 0;
        const phoneOmitted = Boolean(phone.omitted);
        phones.push({
          ipa: phone.ipa,
          percent: toPercent(phoneProb),
          omitted: phoneOmitted,
          weak: phoneOmitted || phoneProb < 0.68
        });
      }
      words.push({
        text: word.text,
        percent,
        tone: omitted ? 'low' : toneFor(percent),
        omitted,
        weak: !omitted && percent < 72,
        phones
      });
      if (omitted) {
        omittedWords.push(word.text);
      } else if (percent < 72) {
        weakWords.push({
          word: word.text,
          score: percent,
          weakPhones: [...new Set(phones.filter((phone) => phone.weak).map((phone) => phone.ipa))].slice(
            0,
            4
          )
        });
      }
    }
    weakWords.sort((a, b) => a.score - b.score);

    return {
      total,
      ...(accuracy !== undefined ? { accuracy: toPercent(accuracy) } : {}),
      ...(fluency !== undefined ? { fluency: toPercent(fluency) } : {}),
      ...(prosodic !== undefined ? { prosodic: toPercent(prosodic) } : {}),
      ...(completeness !== undefined ? { completeness: toPercent(completeness) } : {}),
      warnings: (Array.isArray(result.warnings) ? result.warnings : []).map(friendlyWarning),
      words,
      weakWords: weakWords.slice(0, 8),
      omittedWords
    };
  }
</script>

<script lang="ts">
  import { androidBridge } from '../../bridge';

  interface Props {
    result?: PronunciationResult | null;
    mode?: SpeakingEvalMode;
    targetText?: string;
    onInstall?: () => void;
    onConnectCompanion?: () => void;
  }

  let {
    result = null,
    mode = 'local',
    targetText = '',
    onInstall,
    onConnectCompanion
  }: Props = $props();

  let summary = $derived(mode === 'unavailable' ? null : summarizePronunciation(result));
  let activeMeta = $derived(SPEAKING_EVAL_MODE_META[mode]);

  function triggerInstall() {
    androidBridge.haptic('tap');
    onInstall?.();
  }

  function triggerCompanion() {
    androidBridge.haptic('tap');
    onConnectCompanion?.();
  }
</script>

<section class="m-eval-card" aria-label="口语发音评分">
  <ul class="m-eval-modes" aria-label="评分模式">
    {#each SPEAKING_EVAL_MODES as item (item)}
      <li class="m-eval-mode-item">
        <span
          class="m-eval-mode-chip"
          class:is-active={mode === item}
          aria-current={mode === item ? 'true' : undefined}
        >
          {SPEAKING_EVAL_MODE_META[item].label}
        </span>
      </li>
    {/each}
  </ul>

  {#if mode === 'unavailable'}
    <div class="m-eval-fallback" role="status">
      <h3 class="m-eval-fallback-title">暂不能评分（不估算、不编造分数）</h3>
      <p class="m-eval-fallback-text">
        未安装 <code>pronunciation-en</code> 评分包，且当前未连接电脑伴侣。可以安装本机离线评分包，或连接电脑伴侣进行 0 MB 代评。
      </p>
      {#if onInstall || onConnectCompanion}
        <div class="m-eval-actions">
          {#if onInstall}
            <button
              type="button"
              class="m-eval-action m-pressable is-primary"
              onclick={triggerInstall}
            >
              安装 pronunciation-en（约 73 MB）
            </button>
          {/if}
          {#if onConnectCompanion}
            <button type="button" class="m-eval-action m-pressable" onclick={triggerCompanion}>
              连接电脑伴侣 0 MB 代评
            </button>
          {/if}
        </div>
      {/if}
    </div>
  {:else if summary}
    <header class="m-eval-head">
      <div class="m-eval-score" aria-label={`综合评分 ${summary.total}`}>
        <span class="m-eval-score-value">{summary.total}</span>
        <span class="m-eval-score-unit">分</span>
      </div>
      <div class="m-eval-head-meta">
        <span class="m-eval-mode-badge">{activeMeta.label}</span>
        <span class="m-eval-mode-hint">{activeMeta.hint}</span>
      </div>
    </header>

    {#if targetText}
      <p class="m-eval-target" lang="en">{targetText}</p>
    {/if}

    <div class="m-eval-metrics" aria-label="各项得分">
      {#if summary.accuracy !== undefined}
        <div class="m-eval-metric">
          <span class="m-eval-metric-label">准确度</span>
          <span class="m-eval-metric-value">{summary.accuracy}%</span>
        </div>
      {/if}
      {#if summary.fluency !== undefined}
        <div class="m-eval-metric">
          <span class="m-eval-metric-label">流利度</span>
          <span class="m-eval-metric-value">{summary.fluency}%</span>
        </div>
      {/if}
      {#if summary.prosodic !== undefined}
        <div class="m-eval-metric">
          <span class="m-eval-metric-label">韵律</span>
          <span class="m-eval-metric-value">{summary.prosodic}%</span>
        </div>
      {/if}
      {#if summary.completeness !== undefined}
        <div class="m-eval-metric">
          <span class="m-eval-metric-label">完整度</span>
          <span class="m-eval-metric-value">{summary.completeness}%</span>
        </div>
      {/if}
    </div>

    {#if summary.warnings.length > 0}
      <ul class="m-eval-warnings">
        {#each summary.warnings as warning, i (i)}
          <li>{warning}</li>
        {/each}
      </ul>
    {/if}

    {#if summary.weakWords.length > 0}
      <div class="m-eval-weak">
        <h4 class="m-eval-section-title">弱音定位</h4>
        {#each summary.weakWords as item, i (i)}
          <div class="m-eval-weak-row">
            <span class="m-eval-weak-word">{item.word} <em>{item.score}%</em></span>
            {#if item.weakPhones.length > 0}
              <span class="m-eval-weak-phones">/{item.weakPhones.join(' /')}/</span>
            {/if}
          </div>
        {/each}
      </div>
    {/if}

    {#if summary.words.length > 0}
      <div class="m-eval-words" aria-label="逐词发音反馈">
        {#each summary.words as word, i (i)}
          <span
            class="m-eval-word tone-{word.tone}"
            class:is-omitted={word.omitted}
            class:is-weak={word.weak}
          >
            <span class="m-eval-word-text">{word.text}</span>
            <span class="m-eval-word-score">{word.omitted ? '漏读' : `${word.percent}%`}</span>
            {#if word.phones.length > 0 && (word.weak || word.omitted)}
              <span class="m-eval-phones">
                {#each word.phones as phone, j (j)}
                  <span
                    class="m-eval-phone"
                    class:is-weak={phone.weak}
                    class:is-omitted={phone.omitted}
                  >
                    /{phone.ipa}/{phone.omitted ? ' 漏读' : ` ${phone.percent}%`}
                  </span>
                {/each}
              </span>
            {/if}
          </span>
        {/each}
      </div>
    {/if}
  {:else}
    <div class="m-eval-pending" role="status">
      <span class="m-eval-mode-badge">{activeMeta.label}</span>
      <p class="m-eval-pending-hint">{activeMeta.hint}</p>
      <p class="m-eval-pending-note">尚未收到真实评分结果，不会显示估算分数。</p>
    </div>
  {/if}
</section>

<style>
  .m-eval-card {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
    width: 100%;
    max-width: var(--m-measure-form);
    margin-inline: auto;
    padding: var(--m-space-4);
    border: 1px solid var(--m-rule-soft);
    border-radius: var(--m-radius-lg);
    background: var(--m-surface);
    box-shadow: var(--m-card-shadow);
    color: var(--m-ink);
  }

  .m-eval-modes {
    display: flex;
    flex-wrap: wrap;
    gap: var(--m-space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .m-eval-mode-item {
    display: inline-flex;
  }

  .m-eval-mode-chip {
    padding: 8px;
    border: 1px solid var(--m-rule-soft);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface-soft);
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-weight: 600;
  }

  .m-eval-mode-chip.is-active {
    border-color: var(--m-accent);
    background: var(--m-accent-wash);
    color: var(--m-accent);
  }

  .m-eval-head {
    display: flex;
    align-items: center;
    gap: var(--m-space-4);
  }

  .m-eval-score {
    flex-shrink: 0;
    display: flex;
    align-items: baseline;
    gap: 8px;
    color: var(--m-ink);
  }

  .m-eval-score-value {
    font-size: var(--m-type-hero);
    font-weight: 600;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  .m-eval-score-unit {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-eval-head-meta {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .m-eval-mode-badge {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-accent);
  }

  .m-eval-mode-hint {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-eval-target {
    margin: 0;
    padding: var(--m-space-2) var(--m-space-2);
    border-radius: var(--m-radius-sm);
    background: var(--m-surface-soft);
    font-size: var(--m-type-body);
    line-height: 1.55;
    color: var(--m-ink-2);
  }

  .m-eval-metrics {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(84px, 1fr));
    gap: var(--m-space-2);
  }

  .m-eval-metric {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: var(--m-space-2) var(--m-space-2);
    border-radius: var(--m-radius-sm);
    background: var(--m-surface-soft);
  }

  .m-eval-metric-label {
    font-size: var(--m-type-meta);
    color: var(--m-ink-3);
  }

  .m-eval-metric-value {
    font-size: var(--m-type-body);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--m-ink);
  }

  .m-eval-warnings {
    margin: 0;
    padding: var(--m-space-2) var(--m-space-2) var(--m-space-2) 32px;
    border-radius: var(--m-radius-sm);
    background: var(--m-warning-wash);
    color: var(--m-warning);
    font-size: var(--m-type-meta);
    line-height: 1.55;
  }

  .m-eval-section-title {
    margin: 0 0 var(--m-space-2);
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-2);
  }

  .m-eval-weak {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
  }

  .m-eval-weak-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--m-space-2);
    font-size: var(--m-type-meta);
  }

  .m-eval-weak-word {
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-eval-weak-word em {
    font-style: normal;
    font-variant-numeric: tabular-nums;
    color: var(--m-danger);
  }

  .m-eval-weak-phones {
    font-family: var(--m-font-mono);
    color: var(--m-warning);
  }

  .m-eval-words {
    display: flex;
    flex-wrap: wrap;
    gap: var(--m-space-2);
  }

  .m-eval-word {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    border: 1px solid var(--m-rule-soft);
    background: var(--m-surface-soft);
    font-size: var(--m-type-meta);
    line-height: 1.35;
  }

  .m-eval-word.tone-good {
    border-color: color-mix(in srgb, var(--m-success) 36%, transparent);
    background: var(--m-success-wash);
    color: var(--m-success);
  }

  .m-eval-word.tone-mid {
    border-color: color-mix(in srgb, var(--m-warning) 36%, transparent);
    background: var(--m-warning-wash);
    color: var(--m-warning);
  }

  .m-eval-word.tone-low,
  .m-eval-word.is-omitted {
    border-color: color-mix(in srgb, var(--m-danger) 36%, transparent);
    background: var(--m-danger-wash);
    color: var(--m-danger);
  }

  .m-eval-word-text {
    font-weight: 600;
  }

  .m-eval-word-score {
    font-size: var(--m-type-meta);
    font-variant-numeric: tabular-nums;
  }

  .m-eval-phones {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 0;
  }

  .m-eval-phone {
    padding: 0 8px;
    border-radius: 6px;
    background: var(--m-surface);
    color: var(--m-ink-2);
    font-family: var(--m-font-mono);
    font-size: var(--m-type-meta);
    white-space: nowrap;
  }

  .m-eval-phone.is-weak,
  .m-eval-phone.is-omitted {
    color: var(--m-danger);
    font-weight: 600;
  }

  .m-eval-fallback,
  .m-eval-pending {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
    padding: var(--m-space-2) var(--m-space-4);
    border-radius: var(--m-radius-md);
    background: var(--m-surface-soft);
  }

  .m-eval-fallback {
    background: var(--m-warning-wash);
  }

  .m-eval-fallback-title {
    margin: 0;
    font-size: var(--m-type-body);
    color: var(--m-warning);
  }

  .m-eval-fallback-text,
  .m-eval-pending-hint,
  .m-eval-pending-note {
    margin: 0;
    font-size: var(--m-type-meta);
    line-height: 1.55;
    color: var(--m-ink-2);
  }

  .m-eval-pending-note {
    color: var(--m-ink-3);
  }

  .m-eval-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--m-space-2);
    margin-top: var(--m-space-2);
  }

  .m-eval-action {
    min-height: var(--m-touch-comfort);
    padding: 8px 16px;
    border: 1px solid var(--m-rule-soft);
    border-radius: var(--m-radius-sm);
    background: var(--m-surface);
    color: var(--m-ink);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-eval-action.is-primary {
    border-color: var(--m-accent);
    background: var(--m-accent);
    color: #ffffff;
  }

  .m-eval-action:active {
    transform: scale(0.97);
  }

  @media (prefers-reduced-motion: reduce) {
    .m-eval-action:active {
      transform: none;
    }
  }
</style>
