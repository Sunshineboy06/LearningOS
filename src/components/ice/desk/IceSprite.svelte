<script lang="ts">
  import { onMount } from 'svelte';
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
  const FRAME_MS = 50;

  interface Props {
    motion: IceDeskMotion;
    width?: number;
    height?: number;
    class?: string;
  }

  let { motion, width = 72, height = 144, class: className = '' }: Props = $props();

  let canvas = $state<HTMLCanvasElement | null>(null);
  let spriteName = $derived<SpriteName>(SPRITE_FOR_MOTION[motion] ?? 'idle');
  let controller: { activate: (name: SpriteName) => void } | null = null;
  let activeName: SpriteName | null = null;

  $effect(() => {
    const name = spriteName;
    if (controller && name !== activeName) {
      activeName = name;
      controller.activate(name);
    }
  });

  onMount(() => {
    let active = true;
    let image: HTMLImageElement | undefined;
    let sequence = 0;
    let startedAt = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cache = new Map<SpriteName, HTMLImageElement>();
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');

    function paint() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (!active || !canvas || !image || document.hidden) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const frame = reduced?.matches
        ? 28
        : Math.floor((performance.now() - startedAt) / FRAME_MS) % FRAME_COUNT;
      const sx = (frame % FRAME_COLUMNS) * FRAME_WIDTH;
      const sy = Math.floor(frame / FRAME_COLUMNS) * FRAME_HEIGHT;
      ctx.clearRect(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
      ctx.drawImage(image, sx, sy, FRAME_WIDTH, FRAME_HEIGHT, 0, 0, FRAME_WIDTH, FRAME_HEIGHT);
      if (!reduced?.matches) {
        timer = setTimeout(paint, spriteName === 'idle' ? 94 : 49);
      }
    }

    function activate(name: SpriteName) {
      const id = ++sequence;
      const cached = cache.get(name);
      if (cached) {
        image = cached;
        startedAt = performance.now();
        paint();
        return;
      }
      const img = new Image();
      img.decoding = 'async';
      img.src = `./ice/motion/${name}.webp`;
      const ready = typeof img.decode === 'function' ? img.decode() : undefined;
      void Promise.resolve(ready)
        .then(() => {
          if (!active || id !== sequence) return;
          cache.set(name, img);
          while (cache.size > 2) {
            const oldest = cache.keys().next().value as SpriteName | undefined;
            if (!oldest) break;
            cache.delete(oldest);
          }
          image = img;
          startedAt = performance.now();
          paint();
        })
        .catch(() => {
          // Missing motion art simply leaves the last painted frame in place.
        });
    }

    function onVisibility() {
      if (!document.hidden) {
        startedAt = performance.now();
        paint();
      } else if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }

    document.addEventListener('visibilitychange', onVisibility);
    reduced?.addEventListener?.('change', paint);
    controller = { activate };
    activeName = spriteName;
    activate(spriteName);

    return () => {
      active = false;
      controller = null;
      if (timer) clearTimeout(timer);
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