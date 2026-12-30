<script lang="ts">
  /**
   * 空间物理因果悬浮对话卡（承袭桌面旧皮肤 Ice 面板纯净质感）：
   * - 手机 / 平板竖屏：四周留白、圆角 22px 居中悬浮卡片（max-width: 540px），
   *   从打开它的 Ice 圆球所在位置展开与收回（无锚点时回退到底部正中）；
   * - 平板横屏：紧邻左侧栏、左下角对齐悬浮（width: min(420px, 42vw)），
   *   以 Ice 所在位置为锚点自然生长；
   * - 支持顶部抓手 1:1 跟手下拉收起 / 上拉全高 + snap 触觉 + 系统返回键自动关闭。
   */
  import type { Snippet } from 'svelte';
  import { fade, type TransitionConfig } from 'svelte/transition';
  import Icon from '../../components/Icon.svelte';
  import { androidBridge, type MobileFormFactor } from '../bridge';
  import { mobileFluidEase, mobileSheetOpenEase, prefersReducedMotion } from '../theme/motion';
  import { resolveSheetOrigin, type SheetAnchorPoint } from './sheetAnchor';

  interface Props {
    open?: boolean;
    formFactor: MobileFormFactor;
    title?: string;
    initialSnap?: 'half' | 'full';
    openHaptic?: 'snap' | 'holdStart' | 'none';
    sideAnchor?: 'right' | 'left';
    /** 打开它的 Ice 圆球中心（视口坐标）；聊天卡从该点展开并收回。 */
    anchor?: SheetAnchorPoint | null;
    /** 内容自行管理滚动时（如 Ice 对话抽屉）关闭外层滚动并让内容撑满卡片。 */
    fillBody?: boolean;
    onClose?: () => void;
    headerExtra?: Snippet;
    children: Snippet;
  }

  let {
    open = $bindable(false),
    formFactor,
    title = '',
    initialSnap = 'half',
    openHaptic = 'snap',
    sideAnchor = 'right',
    anchor = null,
    fillBody = false,
    onClose,
    headerExtra,
    children
  }: Props = $props();

  const isLandscape = $derived(formFactor === 'tablet-landscape');

  let snap = $state<'half' | 'full'>('half');
  let dragging = $state(false);
  let dragOffsetY = $state(0);
  let startY = 0;
  let crossedSnapHaptic = false;
  let keyboardInset = $state(0);
  let keyboardOpen = $state(false);
  let wasOpen = false;

  interface SheetTransitionParams {
    landscape: boolean;
    anchor?: SheetAnchorPoint | null;
  }

  function orbAnchoredOpen(node: Element, params: SheetTransitionParams): TransitionConfig {
    if (prefersReducedMotion()) return { duration: 1 };
    const origin = resolveSheetOrigin(node.getBoundingClientRect?.(), params.anchor);
    if (origin) {
      return {
        duration: 200,
        easing: mobileSheetOpenEase,
        css: (t) => {
          const sx = +(0.18 + 0.82 * t).toFixed(4);
          const sy = +(0.14 + 0.86 * t).toFixed(4);
          const opacity = Math.min(1, t * 1.8);
          return `transform-origin: ${origin.ox}px ${origin.oy}px; transform: scale(${sx}, ${sy}); opacity: ${opacity};`;
        }
      };
    }
    const startX = params.landscape ? 16 : 0;
    const startYOffset = params.landscape ? 18 : 24;
    return {
      duration: 200,
      easing: mobileSheetOpenEase,
      css: (t, u) => {
        const sx = +(0.9 + 0.1 * t).toFixed(4);
        const sy = +(0.86 + 0.14 * t).toFixed(4);
        const tx = +(startX * u).toFixed(2);
        const ty = +(startYOffset * u).toFixed(2);
        const opacity = Math.min(1, t * 1.5);
        return `transform: translate3d(${tx}px, ${ty}px, 0) scale(${sx}, ${sy}); opacity: ${opacity};`;
      }
    };
  }

  function orbAnchoredClose(node: Element, params: SheetTransitionParams): TransitionConfig {
    if (prefersReducedMotion()) return { duration: 1 };
    const origin = resolveSheetOrigin(node.getBoundingClientRect?.(), params.anchor);
    if (origin) {
      return {
        duration: 180,
        easing: mobileFluidEase,
        css: (t) => {
          const sx = +(0.18 + 0.82 * t).toFixed(4);
          const sy = +(0.14 + 0.86 * t).toFixed(4);
          return `transform-origin: ${origin.ox}px ${origin.oy}px; transform: scale(${sx}, ${sy}); opacity: ${t};`;
        }
      };
    }
    const endX = params.landscape ? 14 : 0;
    const endYOffset = params.landscape ? 14 : 20;
    return {
      duration: 180,
      easing: mobileFluidEase,
      css: (t, u) => {
        const sx = +(0.92 + 0.08 * t).toFixed(4);
        const sy = +(0.88 + 0.12 * t).toFixed(4);
        const tx = +(endX * u).toFixed(2);
        const ty = +(endYOffset * u).toFixed(2);
        return `transform: translate3d(${tx}px, ${ty}px, 0) scale(${sx}, ${sy}); opacity: ${t};`;
      }
    };
  }

  $effect(() => {
    if (open) {
      if (!wasOpen && openHaptic !== 'none') {
        androidBridge.haptic(openHaptic);
      }
      wasOpen = true;
      snap = initialSnap;
      dragOffsetY = 0;
      const offBack = androidBridge.onSystemBack(() => {
        if (!open) return false;
        closeSheet();
        return true;
      });
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape' && open) {
          e.preventDefault();
          closeSheet();
        }
      };
      if (typeof window !== 'undefined') {
        window.addEventListener('keydown', onKeyDown);
      }
      return () => {
        offBack();
        if (typeof window !== 'undefined') {
          window.removeEventListener('keydown', onKeyDown);
        }
      };
    } else {
      wasOpen = false;
    }
  });

  $effect(() => {
    if (!open || typeof window === 'undefined') return;
    const vv = window.visualViewport;
    let lastWidth = window.innerWidth;
    let layoutHeight = window.innerHeight;
    const update = () => {
      if (window.innerWidth !== lastWidth) {
        lastWidth = window.innerWidth;
        layoutHeight = window.innerHeight;
      }
      if (window.innerHeight > layoutHeight) layoutHeight = window.innerHeight;
      // 输入法有两种表现：覆盖式（visualViewport 缩小）与安卓壳 adjustResize（WebView 实际变矮）。
      const overlay = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
      const resized = layoutHeight - window.innerHeight;
      if (overlay > 80) {
        keyboardOpen = true;
        keyboardInset = Math.round(overlay);
      } else if (resized > 80) {
        keyboardOpen = true;
        keyboardInset = 0;
      } else {
        keyboardOpen = false;
        keyboardInset = 0;
      }
    };
    update();
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      keyboardInset = 0;
      keyboardOpen = false;
    };
  });

  function closeSheet() {
    androidBridge.haptic('snap');
    open = false;
    onClose?.();
  }

  function onHandleDown(e: PointerEvent) {
    if (isLandscape) return;
    dragging = true;
    startY = e.clientY;
    dragOffsetY = 0;
    crossedSnapHaptic = false;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    androidBridge.haptic('press');
  }

  function onHandleMove(e: PointerEvent) {
    if (!dragging) return;
    const dy = e.clientY - startY;
    dragOffsetY = dy < -120 ? -120 + (dy + 120) * 0.25 : dy;
    const crossed = Math.abs(dy) > 72;
    if (crossed && !crossedSnapHaptic) {
      crossedSnapHaptic = true;
      androidBridge.haptic('snap');
    } else if (!crossed && crossedSnapHaptic) {
      crossedSnapHaptic = false;
    }
  }

  function onHandleUp() {
    if (!dragging) return;
    dragging = false;
    if (dragOffsetY > 88) {
      if (snap === 'full') {
        snap = 'half';
        androidBridge.haptic('snap');
      } else {
        closeSheet();
      }
    } else if (dragOffsetY < -60 && snap === 'half') {
      snap = 'full';
      androidBridge.haptic('snap');
    }
    dragOffsetY = 0;
  }
  const dragDismissProgress = $derived(
    !isLandscape && dragOffsetY > 0 ? Math.min(1, dragOffsetY / 220) : 0
  );
  const dragSheetScale = $derived(+(1 - dragDismissProgress * 0.045).toFixed(4));
  const dragBackdropOpacity = $derived(+(1 - dragDismissProgress * 0.65).toFixed(3));
</script>

{#if open}
  <div
    class="m-sheet-backdrop"
    role="presentation"
    transition:fade={{ duration: 200 }}
    style:opacity={dragging ? dragBackdropOpacity : undefined}
    onpointerdown={closeSheet}
  ></div>

  <div
    class="m-sheet"
    class:is-side={isLandscape}
    class:is-anchor-left={isLandscape && sideAnchor === 'left'}
    class:is-full={!isLandscape && snap === 'full'}
    class:is-keyboard={isLandscape && keyboardOpen}
    class:is-dragging={dragging}
    data-sheet-floating="true"
    role="dialog"
    aria-modal="true"
    aria-label={title || 'Ice 悬浮对话卡'}
    style:transform={!isLandscape && dragOffsetY !== 0
      ? `translate3d(0, ${dragOffsetY}px, 0) scale(${dragSheetScale})`
      : undefined}
    style:bottom={isLandscape
      ? `calc(var(--m-safe-bottom) + ${keyboardOpen ? Math.max(12, keyboardInset + 12) : 92}px)`
      : `calc(var(--m-safe-bottom) + ${Math.max(14, keyboardInset + 10)}px)`}
    in:orbAnchoredOpen={{ landscape: isLandscape, anchor }}
    out:orbAnchoredClose={{ landscape: isLandscape, anchor }}
  >
    {#if !isLandscape}
      <div
        class="m-sheet-grip-zone"
        role="slider"
        tabindex="0"
        aria-label="拖拽调整对话卡高度"
        aria-valuemin={0}
        aria-valuemax={2}
        aria-valuenow={snap === 'full' ? 2 : 1}
        onpointerdown={onHandleDown}
        onpointermove={onHandleMove}
        onpointerup={onHandleUp}
        onpointercancel={onHandleUp}
      >
        <span class="m-sheet-grip" aria-hidden="true"></span>
      </div>
    {/if}

    <header class="m-sheet-head">
      <div class="m-sheet-title">{title}</div>
      <div class="m-sheet-actions">
        {#if headerExtra}
          {@render headerExtra()}
        {/if}
        <button
          type="button"
          class="m-sheet-close m-pressable"
          aria-label="关闭"
          onclick={(e) => {
            e.stopPropagation();
            closeSheet();
          }}
        >
          <Icon name="close" size={16} />
        </button>
      </div>
    </header>

    <div class="m-sheet-body" class:is-fill={fillBody}>
      {@render children()}
    </div>
  </div>
{/if}

<style>
  .m-sheet-backdrop {
    position: fixed;
    inset: 0;
    z-index: 160;
    background: var(--m-backdrop);
    touch-action: none;
  }

  .m-sheet {
    position: fixed;
    left: 14px;
    right: 14px;
    width: auto;
    max-width: 540px;
    margin-inline: auto;
    z-index: 170;
    height: min(80dvh, 720px);
    max-height: calc(100dvh - var(--m-safe-top) - 36px);
    display: flex;
    flex-direction: column;
    background: linear-gradient(
      138deg,
      rgba(255, 255, 255, 0.58) 0%,
      rgba(247, 251, 255, 0.44) 55%,
      rgba(238, 246, 255, 0.50) 100%
    );
    backdrop-filter: blur(16px) saturate(1.8);
    -webkit-backdrop-filter: blur(16px) saturate(1.8);
    border-radius: 28px;
    border: 1px solid rgba(255, 255, 255, 0.70);
    box-shadow:
      inset 1px 1.5px 0 rgba(255, 255, 255, 0.86),
      inset -1px -1px 0 rgba(255, 255, 255, 0.26),
      0 0 0 0.5px rgba(19, 57, 106, 0.07),
      0 20px 48px -14px rgba(19, 57, 106, 0.24),
      0 4px 12px rgba(19, 57, 106, 0.07);
    transform-origin: center bottom;
    transition:
      height 340ms var(--m-spring-smooth),
      transform 300ms var(--m-spring-smooth);
    overflow: hidden;
  }

  :global(html[data-theme='dark']) .m-sheet {
    background: linear-gradient(
      152deg,
      rgba(32, 44, 60, 0.80) 0%,
      rgba(18, 25, 36, 0.70) 100%
    );
    backdrop-filter: blur(16px) saturate(1.7);
    -webkit-backdrop-filter: blur(16px) saturate(1.7);
    border-color: rgba(148, 163, 184, 0.20);
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.14),
      0 0 0 0.5px rgba(0, 0, 0, 0.35),
      0 22px 56px rgba(0, 0, 0, 0.56);
  }

  .m-sheet.is-dragging {
    transition: none;
  }

  .m-sheet.is-full {
    height: calc(100dvh - var(--m-safe-top) - 44px);
  }

  .m-sheet.is-side {
    left: auto;
    right: calc(var(--m-safe-right) + 22px);
    margin-inline: 0;
    width: min(420px, 44vw);
    max-width: none;
    height: min(80dvh, 720px);
    max-height: calc(100dvh - var(--m-safe-top) - 116px);
    border-radius: 28px;
    transform-origin: right bottom;
  }

  .m-sheet.is-side.is-anchor-left {
    left: calc(var(--m-rail-w) + var(--m-safe-left) + 18px);
    right: auto;
    transform-origin: left bottom;
  }

  .m-sheet.is-side.is-keyboard {
    top: calc(var(--m-safe-top) + 10px);
    height: auto;
    max-height: none;
  }

  .m-sheet-grip-zone {
    min-height: 32px;
    padding: 8px 0 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    touch-action: none;
    cursor: grab;
  }

  .m-sheet-grip {
    width: 36px;
    height: 4px;
    border-radius: 99px;
    background: var(--m-rule-strong);
  }

  .m-sheet-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 16px 8px;
    border-bottom: var(--m-hairline) solid var(--m-rule);
  }

  .m-sheet.is-side .m-sheet-head {
    padding-top: 16px;
  }

  .m-sheet-title {
    font-size: var(--m-type-body);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-sheet-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .m-sheet-close {
    position: relative;
    z-index: 2;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: var(--m-hairline) solid var(--m-crystal-border);
    background: var(--m-crystal-bg);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9);
    color: var(--m-ink-2);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .m-sheet-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    padding: 16px;
  }

  .m-sheet-body.is-fill {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    padding: 8px 16px 12px;
  }

  .m-sheet-body.is-fill > :global(*) {
    flex: 1;
    min-height: 0;
  }
</style>
