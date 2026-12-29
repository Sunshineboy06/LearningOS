<script lang="ts">
  /**
   * 安卓端首次启动精简引导：一页放下最新版核心能力与今日推送说明。
   * 刻意不做桌宠选择、不做逐字动画、不播放语音，确认后只在本机记录已读。
   */
  import Icon, { type IconName } from '../../components/Icon.svelte';
  import { androidBridge } from '../bridge';

  interface Props {
    onDone: (next?: 'sync') => void;
  }

  let { onDone }: Props = $props();

  const FEATURES: ReadonlyArray<{ icon: IconName; title: string; desc: string }> = [
    {
      icon: 'today',
      title: '今天',
      desc: '接着上次的进度继续学，电脑端的「今日推送」会自动汇总到这里。'
    },
    {
      icon: 'spaces',
      title: '课程',
      desc: '一键开课，实时录音转写与拍照板书，下课自动整理知识概览。'
    },
    {
      icon: 'library',
      title: '阅读与英语',
      desc: '书架分类、点词查词；背词卡/列表、双语精听、口语评测与 Coach 陪练。'
    },
    {
      icon: 'timeline',
      title: '足迹与 Ice',
      desc: '回看提问笔记；点或长按底部 Ice 球提问，设置里可配 AI 接口。'
    }
  ];

  let notifyBusy = $state(false);
  let notifyGranted = $state(false);
  let notifyHint = $state('');

  async function allowNotifications() {
    if (notifyBusy || notifyGranted) return;
    notifyBusy = true;
    androidBridge.haptic('selection');
    try {
      const res = await androidBridge.requestNotificationPermission();
      notifyGranted = res.granted;
      notifyHint = res.granted
        ? '已允许通知，新版本与今日推送发布时会提醒你。'
        : '未允许通知：仍可在「今天」页手动刷新推送，在设置页检查更新。';
    } catch {
      notifyHint = '暂时无法申请通知权限，可在系统设置中允许 Learning OS 通知。';
    } finally {
      notifyBusy = false;
    }
  }

  function finish(next?: 'sync') {
    androidBridge.haptic('tap');
    onDone(next);
  }
</script>

<div
  class="m-onboarding"
  data-mobile-onboarding="true"
  role="dialog"
  aria-modal="true"
  aria-labelledby="m-onboarding-title"
>
  <div class="m-onboarding-card">
    <div class="m-onboarding-scroll">
      <header class="m-onboarding-head">
        <span class="m-onboarding-brand">Learning OS</span>
        <button
          type="button"
          class="m-onboarding-skip m-pressable"
          data-onboarding-skip="true"
          onclick={() => finish()}
        >
          跳过
        </button>
      </header>

      <div class="m-onboarding-title-block">
        <h1 id="m-onboarding-title">欢迎使用 Learning OS</h1>
        <p>阅读、课程、英语与电脑伴侣同步都在这里；有新版本或今日推送时会通知你。</p>
      </div>

      <ul class="m-onboarding-features" data-onboarding-features="true">
        {#each FEATURES as item (item.title)}
          <li class="m-onboarding-feature">
            <span class="m-onboarding-icon" aria-hidden="true"><Icon name={item.icon} size={20} /></span>
            <span class="m-onboarding-feature-copy">
              <strong>{item.title}</strong>
              <span>{item.desc}</span>
            </span>
          </li>
        {/each}
      </ul>

      <section class="m-onboarding-push" data-onboarding-push="true" aria-label="今日推送与更新提醒">
        <div class="m-onboarding-push-head">
          <strong>今日推送与更新</strong>
          <button
            type="button"
            class="m-soft-btn m-pressable"
            data-onboarding-notify="true"
            disabled={notifyBusy}
            onclick={() => void allowNotifications()}
          >
            <Icon name="bell" size={16} />
            {notifyGranted ? '已开启通知' : notifyBusy ? '请求中…' : '允许通知'}
          </button>
        </div>
        <p>配对后「今天」页自动接收每日英文轻读；应用有新版本或热更新时会通知你。</p>
        {#if notifyHint}
          <p class="m-onboarding-hint" role="status" data-onboarding-notify-hint="true">{notifyHint}</p>
        {/if}
      </section>
    </div>

    <div class="m-onboarding-actions">
      <button
        type="button"
        class="m-soft-btn m-pressable"
        data-onboarding-pair="true"
        onclick={() => finish('sync')}
      >
        去配对电脑伴侣
      </button>
      <button
        type="button"
        class="m-cta-btn m-pressable"
        data-onboarding-start="true"
        onclick={() => finish()}
      >
        开始使用
      </button>
    </div>
  </div>
</div>

<style>
  .m-onboarding {
    position: fixed;
    inset: 0;
    z-index: 160;
    display: flex;
    justify-content: center;
    align-items: center;
    overflow: hidden;
    padding: calc(var(--m-safe-top) + var(--m-space-2)) var(--m-margin)
      calc(var(--m-safe-bottom) + var(--m-space-2));
    background: var(--m-bg-canvas);
  }

  .m-onboarding-card {
    width: 100%;
    max-width: var(--m-measure-form);
    max-height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--m-crystal-bg);
    border: var(--m-hairline) solid var(--m-crystal-border);
    border-radius: var(--m-radius-md);
    box-shadow: var(--m-card-shadow);
  }

  .m-onboarding-scroll {
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--m-space-4);
    padding: var(--m-space-4);
    overflow-y: auto;
  }

  .m-onboarding-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--m-space-2);
  }

  .m-onboarding-brand {
    font-size: var(--m-type-meta);
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--m-accent);
  }

  .m-onboarding-skip {
    min-height: var(--m-touch-min);
    padding: 0 var(--m-space-2);
    border: none;
    border-radius: var(--m-radius-pill);
    background: transparent;
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-weight: 600;
    cursor: pointer;
  }

  .m-onboarding-title-block {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
  }

  .m-onboarding-title-block h1 {
    margin: 0;
    font-size: var(--m-type-section);
    line-height: 1.25;
    color: var(--m-ink);
  }

  .m-onboarding-title-block p {
    margin: 0;
    font-size: var(--m-type-body);
    line-height: 1.6;
    color: var(--m-ink-2);
  }

  .m-onboarding-features {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
  }

  .m-onboarding-feature {
    display: flex;
    align-items: flex-start;
    gap: var(--m-space-4);
    padding: var(--m-space-2) var(--m-space-4);
    border-radius: var(--m-radius-md);
    background: var(--m-surface-soft);
  }

  .m-onboarding-icon {
    flex: none;
    width: 36px;
    height: 36px;
    display: grid;
    place-items: center;
    border-radius: var(--m-radius-sm);
    background: var(--m-accent-wash);
    color: var(--m-accent);
  }

  .m-onboarding-feature-copy {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .m-onboarding-feature-copy strong {
    font-size: var(--m-type-body);
    color: var(--m-ink);
  }

  .m-onboarding-feature-copy span {
    font-size: var(--m-type-meta);
    line-height: 1.55;
    color: var(--m-ink-2);
  }

  .m-onboarding-push {
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
    padding: var(--m-space-2) var(--m-space-4);
    border-radius: var(--m-radius-md);
    background: var(--m-accent-wash);
  }

  .m-onboarding-push-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--m-space-2);
  }

  .m-onboarding-push-head strong {
    font-size: var(--m-type-body);
    color: var(--m-ink);
  }

  .m-onboarding-push p {
    margin: 0;
    font-size: var(--m-type-meta);
    line-height: 1.55;
    color: var(--m-ink-2);
  }

  .m-onboarding-push .m-onboarding-hint {
    color: var(--m-success);
  }

  .m-onboarding-actions {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: var(--m-space-2);
    padding: var(--m-space-2) var(--m-space-4) var(--m-space-4);
    border-top: var(--m-hairline) solid var(--m-rule-soft);
    background: var(--m-crystal-bg);
  }

  .m-onboarding-actions .m-cta-btn,
  .m-onboarding-actions .m-soft-btn {
    width: 100%;
    min-height: var(--m-touch-comfort);
    font-size: var(--m-type-body);
  }

  @media (min-width: 600px) {
    .m-onboarding-scroll {
      padding: var(--m-space-6);
    }

    .m-onboarding-actions {
      padding: var(--m-space-2) var(--m-space-6) var(--m-space-6);
      flex-direction: row-reverse;
    }

    .m-onboarding-actions .m-cta-btn,
    .m-onboarding-actions .m-soft-btn {
      flex: 1;
    }
  }
</style>
