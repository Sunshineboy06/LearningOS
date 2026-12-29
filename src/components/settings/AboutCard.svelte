<script lang="ts">
  import Icon from '../Icon.svelte';
  import {
    APP_VERSION,
    FEEDBACK_EMAIL,
    FEEDBACK_GITHUB,
    ICP_FILING,
    ICP_URL,
    OFFICIAL_SITE,
    PSB_FILING,
    PSB_URL,
    RELEASE_NOTES
  } from './releaseNotes';

  // In-app release notes show the latest version only; the full history lives on the official site.
  const latestNote = RELEASE_NOTES[0];
  let copied = $state(false);

  async function copyEmail() {
    try {
      await navigator.clipboard.writeText(FEEDBACK_EMAIL);
      copied = true;
      setTimeout(() => (copied = false), 2200);
    } catch {
      copied = false;
    }
  }
</script>

<section class="tile-card settings-card about-card" aria-labelledby="about-heading">
  <div class="section-head">
    <h2 id="about-heading" class="section-title">关于 Learning OS</h2>
    <p class="section-desc">
      当前版本 <strong class="version">{APP_VERSION}</strong>。更新说明和反馈方式都放在这里，方便随时查看。
    </p>
  </div>

  <div class="about-grid">
    <div class="about-panel">
      <h3>用户反馈</h3>
      <p class="muted-note">遇到问题、想要新功能，或者发现哪里用着别扭，都可以直接发邮件告诉我们。</p>
      <div class="contact-row">
        <a class="contact-email" href={`mailto:${FEEDBACK_EMAIL}`}>
          <Icon name="note" size={15} />
          <span>{FEEDBACK_EMAIL}</span>
        </a>
        <button type="button" class="btn btn-sm" onclick={() => void copyEmail()}>
          <Icon name={copied ? 'check' : 'copy'} size={14} />
          <span>{copied ? '已复制' : '复制邮箱'}</span>
        </button>
      </div>
      <a class="about-link" href={FEEDBACK_GITHUB} target="_blank" rel="noopener noreferrer">
        <Icon name="external" size={14} /> 也可以在 GitHub Issues 提交问题
      </a>

      <div class="about-divider" aria-hidden="true"></div>

      <h3>官网与备案</h3>
      <p class="muted-note">完整介绍、Windows 安装包与更新说明都在官网。</p>
      <a class="site-link" href={OFFICIAL_SITE} target="_blank" rel="noopener noreferrer">
        <Icon name="external" size={15} />
        <span>learningos2026.xyz</span>
      </a>
      <dl class="filing-list" aria-label="网站备案信息">
        <dt>ICP 备案</dt>
        <dd>
          <a href={ICP_URL} target="_blank" rel="noopener noreferrer">{ICP_FILING}</a>
        </dd>
        <dt>公安备案</dt>
        <dd>
          <a href={PSB_URL} target="_blank" rel="noopener noreferrer">{PSB_FILING}</a>
        </dd>
      </dl>
    </div>

    <div class="about-panel">
      <h3>最新更新说明</h3>
      {#if latestNote}
        <div class="note is-open">
          <div class="note-head">
            <strong>{latestNote.version}</strong>
            <span>{latestNote.title}</span>
            <time>{latestNote.date}</time>
          </div>
          {#if latestNote.summary}
            <p class="note-summary">{latestNote.summary}</p>
          {/if}
          {#if latestNote.sections?.length}
            <div class="note-sections">
              {#each latestNote.sections as section (section.title)}
                <section>
                  <h4>{section.title}</h4>
                  <ul>
                    {#each section.items as item (item)}
                      <li>{item}</li>
                    {/each}
                  </ul>
                </section>
              {/each}
            </div>
          {:else}
            <ul>
              {#each latestNote.items as item (item)}
                <li>{item}</li>
              {/each}
            </ul>
          {/if}
        </div>
      {/if}
      <a class="note-history" href={`${OFFICIAL_SITE}/changelog/`} target="_blank" rel="noopener noreferrer">
        <Icon name="external" size={13} /> 查看历史更新日志
      </a>
    </div>
  </div>

  <details class="third-party">
    <summary>第三方语音模型与开源署名</summary>
    <div class="third-party-body">
      <div>
        <h4>离线语音模型</h4>
        <ul>
          <li>
            <strong>Ice 语音（中文）</strong>：由本地 Qwen3-TTS（<strong>Apache 2.0</strong>）以原创 Ice 母带音色合成，
            随应用内置并离线播放。
          </li>
          <li>
            <strong>离线语音转写（SenseVoiceSmall）</strong>：来源 FunAudioLLM / FunASR（Alibaba Group）及 sherpa-onnx ONNX 导出，
            遵循 FunASR 模型开源许可 / MIT；不随安装包内置，由用户在设置中按需下载。
          </li>
          <li>
            <strong>自然语音（Kokoro-82M）</strong>：来源 onnx-community/Kokoro-82M-v1.0-ONNX，
            许可 <strong>Apache 2.0</strong>；音素化使用 eSpeak NG（GPLv3，仅用于本地离线处理）。
          </li>
          <li>
            <strong>美式女声（en_US-ljspeech-medium）</strong>：来源 LJ Speech 数据集，Public Domain；随安装包内置。
          </li>
          <li>
            <strong>美式男声（en_US-joe-medium）</strong>：来源 Rhasspy Piper Voices，CC0。
          </li>
        </ul>
      </div>
      <div>
        <h4>内置开源字体（SIL OFL-1.1，可免费商用）</h4>
        <ul>
          <li><strong>Nunito</strong>：Copyright 2014 The Nunito Project Authors（SIL OFL-1.1）。</li>
          <li><strong>Noto Sans SC（思源黑体）</strong>：Copyright Google Inc.（SIL OFL-1.1）。</li>
          <li><strong>Literata</strong>：Copyright 2017 The Literata Project Authors（SIL OFL-1.1）。</li>
          <li>
            <strong>霞鹜文楷屏显版（LXGW WenKai Screen）</strong>：基于 FONTWORKS Klee One 衍生（SIL OFL-1.1）；Webfont 封装包遵循 MIT。
          </li>
          <li><strong>Liberation Sans</strong>：随 PDF.js 标准字库附带（SIL OFL-1.1）。</li>
        </ul>
      </div>
      <div>
        <h4>基础组件与完整许可文本</h4>
        <p>
          ECDICT（MIT）、PDF.js（Apache 2.0）、ONNX Runtime（MIT）、eSpeak NG（GPLv3，仅用于本地离线音素化，随源码仓库提供对应说明）。
          <a class="about-link" href="./THIRD_PARTY_LICENSES.txt" target="_blank" rel="noopener noreferrer">
            <Icon name="external" size={13} /> 查看完整第三方许可与 OFL-1.1 原文
          </a>
        </p>
      </div>
    </div>
  </details>
</section>

<style>
  .about-card { scroll-margin-top: 92px; }
  .version { font-variant-numeric: tabular-nums; font-weight: 700; color: var(--ink); }
  .about-grid {
    display: grid;
    grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
    gap: 18px;
    margin-top: 16px;
  }
  .about-panel {
    border: 1px solid var(--rule);
    border-radius: 14px;
    background: var(--paper-2);
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }
  h3 { margin: 0; font-size: 14px; font-weight: 700; color: var(--ink); }
  .contact-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .contact-email {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 7px 11px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink);
    font-size: 13.5px;
    font-weight: 600;
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  .contact-email:hover { border-color: var(--green-700); color: var(--green-700); }
  .about-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12.5px;
    color: var(--ink-2);
    text-decoration: none;
    width: fit-content;
  }
  .about-link:hover { color: var(--green-700); text-decoration: underline; }
  .about-divider {
    height: 1px;
    background: var(--rule);
    margin: 2px 0;
  }
  .site-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    width: fit-content;
    max-width: 100%;
    padding: 9px 12px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--green-800);
    font-size: 14px;
    font-weight: 700;
    text-decoration: none;
    transition:
      border-color var(--duration-fast) ease,
      background-color var(--duration-fast) ease;
  }
  .site-link:hover {
    border-color: var(--green-700);
    background: var(--green-wash);
  }
  .filing-list {
    margin: 2px 0 0;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 6px 10px;
    align-items: baseline;
    font-size: 12.5px;
  }
  .filing-list dt {
    color: var(--ink-3);
    white-space: nowrap;
  }
  .filing-list dd {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .filing-list a {
    color: var(--ink-2);
    text-decoration: none;
  }
  .filing-list a:hover {
    color: var(--green-700);
    text-decoration: underline;
  }
  .note {
    border-top: 1px solid var(--rule);
    padding-top: 8px;
  }
  .note.is-open { border-top: 0; padding-top: 0; }
  .note-head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: 13px;
    color: var(--ink-2);
  }
  .note-head strong { color: var(--ink); font-variant-numeric: tabular-nums; }
  .note-head time { margin-left: auto; color: var(--ink-3); font-size: 11.5px; }
  .note ul {
    margin: 8px 0 4px;
    padding-left: 18px;
    display: grid;
    gap: 5px;
    font-size: 12.8px;
    line-height: 1.6;
    color: var(--ink-2);
  }
  .note-summary {
    margin: 8px 0 2px;
    font-size: 12.8px;
    line-height: 1.65;
    color: var(--ink-2);
  }
  .note-sections { display: grid; gap: 9px; margin-top: 2px; }
  .note-sections section { display: grid; gap: 2px; }
  .note-sections h4 {
    margin: 0;
    font-size: 12.8px;
    font-weight: 700;
    color: var(--ink);
  }
  .note-sections ul { margin-top: 2px; }
  .note-history {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    width: fit-content;
    margin-top: 2px;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--green-700);
    text-decoration: none;
  }
  .note-history:hover { text-decoration: underline; }
  .third-party {
    margin-top: 16px;
    border-top: 1px dashed var(--rule);
    padding-top: 12px;
    font-size: 12.5px;
    color: var(--ink-2);
  }
  .third-party > summary {
    width: fit-content;
    cursor: pointer;
    font-weight: 600;
    color: var(--ink-2);
  }
  .third-party > summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
    border-radius: 4px;
  }
  .third-party-body {
    display: grid;
    gap: 12px;
    margin-top: 10px;
  }
  .third-party-body h4 {
    margin: 0 0 5px;
    font-size: 13px;
    font-weight: 700;
    color: var(--ink);
  }
  .third-party-body ul {
    margin: 0;
    padding-left: 18px;
    display: grid;
    gap: 4px;
    line-height: 1.65;
  }
  .third-party-body p {
    margin: 0;
    line-height: 1.65;
  }
  .third-party-body strong { color: var(--ink); }
  @media (max-width: 820px) {
    .about-grid { grid-template-columns: minmax(0, 1fr); }
  }
</style>
