<script lang="ts">
  import Icon from './Icon.svelte';

  interface Props {
    title: string;
    desc: string;
    onCard: () => void;
    onList: () => void;
    cardDesc?: string;
    listDesc?: string;
  }

  let {
    title,
    desc,
    onCard,
    onList,
    cardDesc = '一次只专注一个单词，先回忆再核对释义。',
    listDesc = '英文、中文两列对照，遮住一侧整页自测。'
  }: Props = $props();
</script>

<section class="study-launcher" aria-label="进入沉浸背诵" data-tour="vocab-launcher">
  <div class="launcher-head">
    <span class="launcher-kicker">沉浸背诵</span>
    <h3 class="launcher-title">{title}</h3>
    <p class="launcher-desc">{desc}</p>
  </div>
  <div class="launcher-modes" role="group" aria-label="选择背诵方式">
    <button type="button" class="launcher-mode" onclick={onCard}>
      <span class="mode-icon" aria-hidden="true"><Icon name="review" size={19} /></span>
      <span class="mode-text">
        <strong>卡片背诵</strong>
        <span>{cardDesc}</span>
      </span>
      <span class="mode-cta">进入 <Icon name="play" size={12} /></span>
    </button>
    <button type="button" class="launcher-mode" onclick={onList}>
      <span class="mode-icon" aria-hidden="true"><Icon name="columns" size={19} /></span>
      <span class="mode-text">
        <strong>列表背诵</strong>
        <span>{listDesc}</span>
      </span>
      <span class="mode-cta">进入 <Icon name="play" size={12} /></span>
    </button>
  </div>
</section>

<style>
  .study-launcher {
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-top: 18px;
    padding: 20px;
    border: 1px solid color-mix(in srgb, var(--green-700) 22%, var(--rule));
    border-radius: 16px;
    background:
      linear-gradient(135deg, color-mix(in srgb, var(--green-wash) 48%, var(--card)), var(--card) 62%);
    box-shadow: var(--shadow-card);
  }

  .launcher-head {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .launcher-kicker {
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.14em;
    color: var(--green-700);
  }

  .launcher-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 21px;
    font-weight: 700;
    line-height: 1.3;
    color: var(--ink);
  }

  .launcher-desc {
    margin: 0;
    max-width: 62ch;
    font-size: 13px;
    line-height: 1.65;
    color: var(--ink-2);
  }

  .launcher-modes {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .launcher-mode {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
    gap: 6px 11px;
    width: 100%;
    min-width: 0;
    padding: 15px 15px 13px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: color-mix(in srgb, var(--card) 86%, transparent);
    color: var(--ink);
    text-align: left;
    font: inherit;
    cursor: pointer;
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease,
      transform var(--duration-fast) ease,
      box-shadow var(--duration-fast) ease;
  }

  .launcher-mode:hover {
    border-color: color-mix(in srgb, var(--green-700) 45%, var(--rule));
    background: var(--card);
    transform: translateY(-1px);
    box-shadow: 0 6px 18px rgba(19, 57, 106, 0.08);
  }

  .launcher-mode:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }

  .mode-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 10px;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .mode-text {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .mode-text strong {
    font-size: 14.5px;
    font-weight: 700;
    color: var(--ink);
  }

  .mode-text span {
    font-size: 12px;
    line-height: 1.55;
    color: var(--ink-3);
  }

  .mode-cta {
    grid-column: 2;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-top: 2px;
    font-size: 12px;
    font-weight: 650;
    color: var(--green-800);
  }

  @media (max-width: 600px) {
    .study-launcher {
      padding: 16px;
    }

    .launcher-modes {
      grid-template-columns: 1fr;
    }
  }
</style>