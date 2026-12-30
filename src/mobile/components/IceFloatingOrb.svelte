<script lang="ts">
  /**
   * 底部正中「灵动 Ice 悬浮球」（Muse 感 Q 弹果冻阻尼 + 长按原地声纹波动）
   * - 轻点松手：过冲 Q 弹回弹 → 打开干净的 Ice 输入对话框（开启瞬间双脉冲震动）
   * - 长按 >240ms：不弹对话框！就在手指按住的原地，球体丝滑扩张并化作动态声纹图案波动 + 柔光涟漪；
   *   松手立即完成采集并交由 Ice 回复；按住时上滑 >56px 提示并取消本次语音。
   */
  import { androidBridge, type IceOrbMood, type IceOrbScene } from '../bridge';
  import { createMobileSpring } from '../theme/motion';

  interface Props {
    scene?: IceOrbScene;
    mood?: IceOrbMood;
    compact?: boolean;
    active?: boolean;
    /** 当前环境没有语音识别能力时，长按不再假录音也不会误开对话框，只有轻点才打开。 */
    voiceHoldEnabled?: boolean;
    /** 允许按住拖动：超过阈值后交给 onDrag 接管位置，松手不再触发轻点或长按语音。 */
    draggable?: boolean;
    ariaLabel?: string;
    onDrag?: (info: { phase: 'move' | 'end' | 'cancel'; dx: number; dy: number }) => void;
    onTap?: () => void;
    onVoiceHoldStart?: () => void;
    onVoiceHoldEnd?: (cancelled: boolean) => void;
  }

  let {
    scene = 'base',
    mood = 'idle',
    compact = false,
    active = false,
    voiceHoldEnabled = true,
    draggable = false,
    ariaLabel = '',
    onDrag,
    onTap,
    onVoiceHoldStart,
    onVoiceHoldEnd
  }: Props = $props();

  const HOLD_THRESHOLD_MS = 240;
  const LONG_PRESS_IGNORE_MS = 420;
  const CANCEL_DRAG_UP_PX = 56;
  // 触屏轻点常带 6–12px 手指抖动，阈值过小会把轻点误判成拖动。
  const DRAG_THRESHOLD_PX = 12;

  const scaleX = createMobileSpring('bouncy', 1);
  const scaleY = createMobileSpring('bouncy', 1);
  const offsetX = createMobileSpring('bouncy', 0);
  const offsetY = createMobileSpring('bouncy', 0);

  let pressed = $state(false);
  let voiceHolding = $state(false);
  let cancelZone = $state(false);
  let pointerId: number | null = null;
  let startX = 0;
  let startY = 0;
  let holdTimer: ReturnType<typeof setTimeout> | null = null;
  let tapSuppressed = false;
  let dragMoved = false;
  let dragDx = 0;
  let dragDy = 0;
  let imgFailed = $state(false);

  const sceneAvatarSrc = $derived.by(() => {
    if (scene === 'reading') return './ice/academy.webp';
    if (scene === 'english') return './ice/listen.webp';
    return './ice/ice-avatar.png';
  });

  const showOrbWave = $derived(voiceHolding || mood === 'listen');

  $effect(() => {
    void sceneAvatarSrc;
    imgFailed = false;
  });

  $effect(() => {
    if (mood === 'jump') {
      scaleX.target = 1.09;
      scaleY.target = 0.93;
      offsetY.target = -7;
      const t = setTimeout(() => {
        scaleX.target = 1;
        scaleY.target = 1;
        offsetY.target = 0;
      }, 220);
      return () => clearTimeout(t);
    }
    if (mood === 'nod') {
      offsetY.target = 3;
      const t = setTimeout(() => {
        offsetY.target = 0;
      }, 190);
      return () => clearTimeout(t);
    }
  });

  function clearHoldTimer() {
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
  }

  function resetJelly() {
    scaleX.target = 1;
    scaleY.target = 1;
    offsetX.target = 0;
    offsetY.target = 0;
  }

  function onPointerDown(e: PointerEvent) {
    if (pointerId !== null) return;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    pressed = true;
    voiceHolding = false;
    cancelZone = false;
    tapSuppressed = false;
    dragMoved = false;
    dragDx = 0;
    dragDy = 0;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

    scaleX.target = 0.91;
    scaleY.target = 0.86;
    androidBridge.haptic('press');

    clearHoldTimer();
    if (!voiceHoldEnabled) {
      // 无语音长按时长按不当作轻点：超过阈值就取消本次点按，避免长按误开对话框。
      holdTimer = setTimeout(() => {
        holdTimer = null;
        if (!pressed) return;
        tapSuppressed = true;
        resetJelly();
      }, LONG_PRESS_IGNORE_MS);
      return;
    }
    holdTimer = setTimeout(() => {
      if (!pressed) return;
      voiceHolding = true;
      scaleX.target = 1.18;
      scaleY.target = 1.18;
      offsetY.target = -6;
      androidBridge.haptic('holdStart');
      onVoiceHoldStart?.();
    }, HOLD_THRESHOLD_MS);
  }

  function onPointerMove(e: PointerEvent) {
    if (pointerId !== e.pointerId || !pressed) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (draggable && !voiceHolding) {
      if (!dragMoved && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
        dragMoved = true;
        clearHoldTimer();
        scaleX.target = 1.03;
        scaleY.target = 1.03;
        offsetX.target = 0;
        offsetY.target = 0;
        androidBridge.haptic('selection');
      }
      if (dragMoved) {
        dragDx = dx;
        dragDy = dy;
        onDrag?.({ phase: 'move', dx, dy });
        return;
      }
    }

    if (voiceHolding) {
      offsetX.target = Math.max(-14, Math.min(14, dx * 0.16));
      offsetY.target = Math.max(-24, Math.min(6, -6 + dy * 0.18));
      const nowCancel = dy < -CANCEL_DRAG_UP_PX;
      if (nowCancel !== cancelZone) {
        cancelZone = nowCancel;
        androidBridge.haptic(nowCancel ? 'holdCancel' : 'selection');
      }
      return;
    }

    if (tapSuppressed) return;
    offsetX.target = Math.max(-10, Math.min(10, dx * 0.2));
    offsetY.target = Math.max(-14, Math.min(8, dy * 0.22));
  }

  function finishPointer(e: PointerEvent, aborted: boolean) {
    if (pointerId !== e.pointerId) return;
    pointerId = null;
    const wasHolding = voiceHolding;
    const wasDrag = dragMoved;
    const wasSuppressed = tapSuppressed;
    const cancelled = aborted || cancelZone;
    pressed = false;
    voiceHolding = false;
    cancelZone = false;
    dragMoved = false;
    tapSuppressed = false;
    clearHoldTimer();

    if (wasDrag) {
      resetJelly();
      onDrag?.({ phase: aborted ? 'cancel' : 'end', dx: dragDx, dy: dragDy });
      return;
    }

    if (wasHolding) {
      resetJelly();
      androidBridge.haptic(cancelled ? 'holdCancel' : 'snap');
      onVoiceHoldEnd?.(cancelled);
      return;
    }

    if (aborted || wasSuppressed) {
      resetJelly();
      return;
    }

    scaleX.target = 1.08;
    scaleY.target = 1.08;
    offsetY.target = -4;
    setTimeout(resetJelly, 180);
    onTap?.();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onTap?.();
    }
  }
</script>

<div class="orb-wrap" class:is-compact={compact}>
  {#if voiceHolding}
    <span class="orb-hold-hint" class:is-cancel={cancelZone} aria-live="polite">
      {cancelZone ? '松手取消' : '上滑取消'}
    </span>
  {/if}

  <button
    type="button"
    class="ice-orb m-glass-pill"
    class:is-active={active}
    class:is-thinking={mood === 'think'}
    class:is-talking={mood === 'talk'}
    class:is-listening={showOrbWave}
    class:is-cancel={cancelZone}
    class:is-draggable={draggable}
    aria-label={ariaLabel || (voiceHoldEnabled
      ? '唤起 Ice 伴学（轻点打开对话框，长按原地声纹说话）'
      : '唤起 Ice 伴学（轻点打开对话框）')}
    aria-pressed={active || voiceHolding}
    style:transform={`translate3d(${offsetX.current}px, ${offsetY.current}px, 0) scale(${scaleX.current}, ${scaleY.current})`}
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={(e) => finishPointer(e, false)}
    onpointercancel={(e) => finishPointer(e, true)}
    oncontextmenu={(e) => e.preventDefault()}
    onkeydown={onKeyDown}
  >
    <span class="orb-ring" aria-hidden="true"></span>
    <span class="orb-core" aria-hidden="true">
      {#if !imgFailed}
        <img
          class="orb-avatar"
          class:is-hidden={showOrbWave}
          src={sceneAvatarSrc}
          alt=""
          draggable="false"
          onerror={() => (imgFailed = true)}
        />
      {:else if !showOrbWave}
        <span class="orb-glyph">✦</span>
      {/if}

      {#if showOrbWave}
        <span class="orb-core-wave" class:is-cancel={cancelZone}>
          <i></i><i></i><i></i><i></i><i></i>
        </span>
      {/if}
    </span>

    {#if showOrbWave}
      <span class="orb-ripple" class:is-cancel={cancelZone} aria-hidden="true"></span>
      <span class="orb-ripple is-second" class:is-cancel={cancelZone} aria-hidden="true"></span>
    {/if}
  </button>
</div>

<style>
  .orb-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    user-select: none;
    -webkit-user-select: none;
  }

  .orb-hold-hint {
    position: absolute;
    bottom: calc(100% + 14px);
    left: 50%;
    transform: translateX(-50%);
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(19, 57, 106, 0.72);
    color: #ffffff;
    font-size: var(--m-type-meta);
    font-weight: 600;
    letter-spacing: 0.02em;
    white-space: nowrap;
    pointer-events: none;
    animation: orb-hint-in 220ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .orb-hold-hint.is-cancel {
    background: rgba(192, 57, 43, 0.88);
  }

  .ice-orb {
    position: relative;
    width: 60px;
    height: 60px;
    padding: 0;
    border-radius: 50%;
    border: 1.5px solid rgba(255, 255, 255, 0.82);
    background:
      radial-gradient(120% 95% at 24% 16%, rgba(255, 255, 255, 0.82) 0%, rgba(226, 242, 255, 0.44) 48%, rgba(43, 127, 255, 0.20) 100%);
    box-shadow:
      inset 0 2px 1px rgba(255, 255, 255, 0.90),
      inset 0 -3px 6px rgba(19, 57, 106, 0.10),
      0 0 0 0.5px rgba(19, 57, 106, 0.08),
      0 10px 24px -4px rgba(19, 57, 106, 0.24),
      0 2px 8px rgba(43, 127, 255, 0.20);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    touch-action: none;
    will-change: transform;
    overflow: visible;
    transition:
      background 260ms ease,
      border-color 260ms ease,
      box-shadow 200ms ease;
  }

  .ice-orb::after {
    content: '';
    position: absolute;
    top: 4px;
    left: 11px;
    right: 11px;
    height: 14px;
    border-radius: 999px;
    background: linear-gradient(180deg, rgba(255, 255, 255, 0.62) 0%, rgba(255, 255, 255, 0) 100%);
    pointer-events: none;
    z-index: 3;
  }

  .ice-orb.is-draggable {
    cursor: grab;
  }

  .ice-orb.is-listening {
    border-color: var(--m-accent);
    background: linear-gradient(145deg, #2b7fff 0%, #13396a 100%);
    box-shadow:
      inset 0 1.5px 0 rgba(255, 255, 255, 0.42),
      0 12px 32px rgba(43, 127, 255, 0.42),
      0 0 0 5px color-mix(in srgb, var(--m-accent) 20%, transparent);
  }

  .ice-orb.is-cancel {
    border-color: var(--m-danger);
    background: linear-gradient(145deg, #e05a4d 0%, #a82c20 100%);
    box-shadow:
      inset 0 1.5px 0 rgba(255, 255, 255, 0.35),
      0 12px 28px rgba(192, 57, 43, 0.38),
      0 0 0 5px color-mix(in srgb, var(--m-danger) 20%, transparent);
  }

  :global(html[data-theme='dark']) .ice-orb:not(.is-listening):not(.is-cancel) {
    background:
      radial-gradient(110% 90% at 24% 16%, rgba(123, 180, 255, 0.36) 0%, rgba(20, 36, 60, 0.9) 58%, rgba(11, 19, 32, 0.96) 100%);
    box-shadow:
      inset 0 1px 0 rgba(180, 214, 255, 0.36),
      0 10px 28px rgba(0, 0, 0, 0.54),
      0 0 20px rgba(90, 160, 255, 0.26);
  }

  .orb-wrap.is-compact .ice-orb {
    width: 52px;
    height: 52px;
  }

  .orb-ring {
    position: absolute;
    inset: -3px;
    border-radius: 50%;
    border: 1.5px solid transparent;
    pointer-events: none;
    transition: opacity 280ms ease;
    opacity: 0.45;
  }

  .ice-orb.is-thinking .orb-ring {
    opacity: 1;
    border-top-color: var(--m-accent);
    border-right-color: color-mix(in srgb, var(--m-accent) 45%, transparent);
    animation: orb-spin 1.6s linear infinite;
  }

  .ice-orb.is-talking .orb-ring,
  .ice-orb.is-active .orb-ring {
    opacity: 0.95;
    border-color: color-mix(in srgb, var(--m-accent) 55%, transparent);
    animation: orb-breathe 2.2s ease-in-out infinite;
  }

  .orb-core {
    position: relative;
    width: 52px;
    height: 52px;
    border-radius: 50%;
    overflow: hidden;
    display: inline-flex;
    align-items: flex-end;
    justify-content: center;
    animation: orb-float 4.2s ease-in-out infinite;
  }

  .orb-wrap.is-compact .orb-core {
    width: 44px;
    height: 44px;
  }

  .orb-avatar {
    width: 100%;
    height: 100%;
    object-fit: contain;
    object-position: center bottom;
    pointer-events: none;
    transition: opacity 200ms ease, transform 200ms ease;
  }

  .orb-avatar.is-hidden {
    opacity: 0;
    transform: scale(0.8);
  }

  .orb-core-wave {
    position: absolute;
    inset: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 3.5px;
    pointer-events: none;
  }

  .orb-core-wave i {
    display: block;
    width: 3.2px;
    border-radius: 99px;
    background: linear-gradient(180deg, #ffffff 0%, #cde7ff 100%);
    animation: orb-soundbar 0.85s ease-in-out infinite;
  }

  .orb-core-wave.is-cancel i {
    background: rgba(255, 255, 255, 0.82);
    animation-duration: 1.4s;
  }

  .orb-core-wave i:nth-child(1) { height: 10px; animation-delay: 0.04s; }
  .orb-core-wave i:nth-child(2) { height: 20px; animation-delay: 0.16s; }
  .orb-core-wave i:nth-child(3) { height: 28px; animation-delay: 0.28s; }
  .orb-core-wave i:nth-child(4) { height: 19px; animation-delay: 0.12s; }
  .orb-core-wave i:nth-child(5) { height: 11px; animation-delay: 0.24s; }

  .orb-glyph {
    font-size: var(--m-type-title);
    color: var(--m-primary);
    line-height: 1;
    margin: auto;
  }

  .orb-ripple {
    position: absolute;
    inset: -8px;
    border-radius: 50%;
    border: 2px solid var(--m-accent);
    opacity: 0;
    pointer-events: none;
    animation: orb-ripple 1.4s cubic-bezier(0.22, 1, 0.36, 1) infinite;
  }

  .orb-ripple.is-second {
    animation-delay: 0.7s;
  }

  .orb-ripple.is-cancel {
    border-color: var(--m-danger);
  }

  @keyframes orb-hint-in {
    from {
      opacity: 0;
      transform: translateX(-50%) translateY(6px);
    }
    to {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
  }

  @keyframes orb-soundbar {
    0%,
    100% {
      transform: scaleY(0.35);
      opacity: 0.78;
    }
    50% {
      transform: scaleY(1.18);
      opacity: 1;
    }
  }

  @keyframes orb-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @keyframes orb-breathe {
    0%,
    100% {
      transform: scale(1);
      opacity: 0.62;
    }
    50% {
      transform: scale(1.06);
      opacity: 1;
    }
  }

  @keyframes orb-float {
    0%,
    100% {
      transform: translateY(0);
    }
    50% {
      transform: translateY(-2px);
    }
  }

  @keyframes orb-ripple {
    0% {
      transform: scale(0.94);
      opacity: 0.75;
    }
    100% {
      transform: scale(1.56);
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .orb-core,
    .orb-ring,
    .orb-ripple,
    .orb-core-wave i {
      animation: none !important;
    }
  }
</style>
