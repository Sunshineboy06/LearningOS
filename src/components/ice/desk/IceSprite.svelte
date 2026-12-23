<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { IceDeskMotion } from '../../../lib';

  type SpriteName = 'idle' | 'listen' | 'think' | 'talk' | 'nod' | 'read' | 'question' | 'eye';

  const SPRITE_FOR_MOTION: Record<IceDeskMotion, SpriteName> = {
    idle: 'idle',
    listen: 'listen',
    think: 'think',
    tool: 'read',
    navigate: 'eye',
    talk: 'talk',
    done: 'nod',
    question: 'question',
    celebrate: 'nod'
  };

  const FRAME_WIDTH = 144;
  const FRAME_HEIGHT = 288;
  const FRAME_COLUMNS = 12;
  const FRAME_COUNT = 72;
  // Idle stays deliberately slow so the always-on desktop pet does not repaint 10 times a second.
  const IDLE_FRAME_MS = 260;
  const ACTIVE_FRAME_MS = 60;

  interface Props {
    motion: IceDeskMotion;
    width?: number;
    height?: number;
    class?: string;
    active?: boolean;
  }

  let { motion, width = 72, height = 144, class: className = '', active = true }: Props = $props();

  let canvas = $state<HTMLCanvasElement | null>(null);
  let spriteName = $derived<SpriteName>(SPRITE_FOR_MOTION[motion] ?? 'idle');
  let controller: { activate: (name: SpriteName) => void; setActive: (on: boolean) => void } | null = null;
  let activeName: SpriteName | null = null;
  let activeFlag = untrack(() => active);

  $effect(() => {
    const name = spriteName;
    const on = active;
    activeFlag = on;
    if (!controller) return;
    if (name !== activeName) {
      activeName = name;
      controller.activate(name);
    }
    controller.setActive(on);
  });

  onMount(() => {
    let mounted = true;
    let isActive = active;
    let image: HTMLImageElement | undefined;
    let sequence = 0;
    let frameIndex = 0;
    let currentName: SpriteName = spriteName;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cache = new Map<SpriteName, HTMLImageElement>();
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');

    function stopTimer() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }

    function paint() {
      stopTimer();
      if (!mounted || !isActive || !canvas || !image || document.hidden) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const frame = reduced?.matches ? 28 : frameIndex % FRAME_COUNT;
      const sx = (frame % FRAME_COLUMNS) * FRAME_WIDTH;
      const sy = Math.floor(frame / FRAME_COLUMNS) * FRAME_HEIGHT;
      ctx.clearRect(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
      ctx.drawImage(image, sx, sy, FRAME_WIDTH, FRAME_HEIGHT, 0, 0, FRAME_WIDTH, FRAME_HEIGHT);
      if (!reduced?.matches) {
        frameIndex = (frameIndex + 1) % FRAME_COUNT;
        timer = setTimeout(paint, currentName === 'idle' ? IDLE_FRAME_MS : ACTIVE_FRAME_MS);
      }
    }

    function activate(name: SpriteName) {
      const id = ++sequence;
      currentName = name;
      frameIndex = 0;
      const cached = cache.get(name);
      if (cached) {
        image = cached;
        paint();
        return;
      }
      const img = new Image();
      img.decoding = 'async';
      img.src = `./ice/motion/${name}.webp`;
      const ready = typeof img.decode === 'function' ? img.decode() : undefined;
      void Promise.resolve(ready)
        .then(() => {
          if (!mounted || id !== sequence) return;
          cache.set(name, img);
          while (cache.size > 2) {
            const oldest = cache.keys().next().value as SpriteName | undefined;
            if (!oldest) break;
            cache.delete(oldest);
          }
          image = img;
          frameIndex = 0;
          paint();
        })
        .catch(() => {
          // Missing motion art simply leaves the last painted frame in place.
        });
    }

    function setActive(on: boolean) {
      if (isActive === on) return;
      isActive = on;
      if (!on) {
        stopTimer();
      } else if (mounted) {
        paint();
      }
    }

    function onVisibility() {
      if (!document.hidden) {
        paint();
      } else {
        stopTimer();
      }
    }

    document.addEventListener('visibilitychange', onVisibility);
    reduced?.addEventListener?.('change', paint);
    controller = { activate, setActive };
    activeName = spriteName;
    isActive = activeFlag;
    activate(spriteName);

    return () => {
      mounted = false;
      controller = null;
      stopTimer();
      document.removeEventListener('visibilitychange', onVisibility);
      reduced?.removeEventListener?.('change', paint);
      cache.clear();
      image = undefined;
    };
  });
</script>

<canvas
  bind:this={canvas}
  class="ice-sprite {className}"
  width={FRAME_WIDTH}
  height={FRAME_HEIGHT}
  style={`width: ${width}px; height: ${height}px;`}
  aria-hidden="true"
></canvas>

<style>
  .ice-sprite {
    display: block;
    max-width: none;
    pointer-events: none;
    user-select: none;
    -webkit-user-select: none;
  }
</style>