<script lang="ts">
  /**
   * 「今天」顶部极轻自然天光氛围（严格遵循桌面旧皮肤纯净底色与 120fps 铁律）：
   * - 仅在「今天」路由渲染极克制的顶部天光溢彩（让透明状态栏与圆角天空视窗呼吸融合）；
   * - 其余学习空间（课程 / 阅读 / 英语 / 足迹 / 同步 / 设置）保持 100% 纯净 #edf3f9 / #0f1419 纸底；
   * - 零 mask-image，仅单层微透实景天空图 + 底部无缝融入纯色纸底。
   */
  import type { MobileRoute } from './MobileNav.svelte';

  interface Props {
    route: MobileRoute;
    theme: 'light' | 'dark';
    skyMood?: 'dawn' | 'day' | 'sunset' | 'night';
  }

  let { route, theme, skyMood }: Props = $props();

  const isToday = $derived(route === 'today');

  const phase = $derived.by<'day' | 'dawn' | 'sunset' | 'night'>(() => {
    if (skyMood) return skyMood;
    if (theme === 'dark') return 'night';
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 9) return 'dawn';
    if (hour >= 17 && hour < 20) return 'sunset';
    return 'day';
  });

  const skyImageSrc = $derived.by(() => {
    if (phase === 'dawn') return '/sky/dawn.webp';
    if (phase === 'sunset') return '/sky/sunset.webp';
    return '/sky/day.webp';
  });
</script>

{#if isToday}
  <div
    class="m-sky-backdrop"
    data-phase={phase}
    data-theme-mode={theme}
    aria-hidden="true"
  >
    <div class="m-sky-photo" style:background-image={`url('${skyImageSrc}')`}></div>
    <div class="m-sky-fade"></div>
  </div>
{/if}

<style>
  /* 极克制的顶部天光氛围，仅温柔承托边到边状态栏，不污染下方纯净 #edf3f9 纸底 */
  .m-sky-backdrop {
    position: fixed;
    inset: 0 0 auto;
    height: min(30vh, 250px);
    z-index: 0;
    overflow: hidden;
    pointer-events: none;
    contain: layout paint;
  }

  .m-sky-photo {
    position: absolute;
    inset: 0;
    background-size: cover;
    background-position: center 20%;
    background-repeat: no-repeat;
    opacity: 0.09;
    filter: saturate(0.75) brightness(1.12);
    transition: opacity 280ms ease;
  }

  .m-sky-backdrop[data-phase='dawn'] .m-sky-photo,
  .m-sky-backdrop[data-phase='sunset'] .m-sky-photo {
    background-position: center 54%;
    opacity: 0.11;
  }

  .m-sky-backdrop[data-theme-mode='dark'] .m-sky-photo {
    opacity: 0.07;
    filter: saturate(0.55) brightness(0.32);
  }

  .m-sky-fade {
    position: absolute;
    inset: 0;
    background: linear-gradient(
      180deg,
      rgba(237, 243, 249, 0.24) 0%,
      rgba(237, 243, 249, 0.72) 56%,
      #edf3f9 100%
    );
  }

  .m-sky-backdrop[data-theme-mode='dark'] .m-sky-fade {
    background: linear-gradient(
      180deg,
      rgba(15, 20, 25, 0.28) 0%,
      rgba(15, 20, 25, 0.78) 58%,
      #0f1419 100%
    );
  }
</style>
