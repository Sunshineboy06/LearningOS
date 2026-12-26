<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { STRIDE } from './petGait';
  import { preferences, watchSkin, type Skin } from './petSkin';
  import { paintPortrait, usesPortrait, loadRig, paintSkin, type SkinRig } from './skinMotion';
  import { idleFrame } from './petIdle';
  import type { IceDeskMotion } from '../../../lib';

  type SpriteMotion = IceDeskMotion | 'hello' | 'eye' | 'walk' | 'jump';
  type SpriteName = 'hello' | 'idle' | 'listen' | 'think' | 'talk' | 'nod' | 'read' | 'question' | 'eye' | 'walk' | 'celebrate' | 'jump';

  const SPRITE_FOR_MOTION: Record<SpriteMotion, SpriteName> = {
    hello: 'hello',
    jump: 'jump',
    walk: 'walk',
    eye: 'eye',
    idle: 'idle',
    listen: 'listen',
    think: 'think',
    tool: 'read',
    navigate: 'eye',
    talk: 'talk',
    done: 'nod',
    question: 'question',
    celebrate: 'celebrate'
  };

  const FRAME_WIDTH = 144;
  const FRAME_HEIGHT = 288;
  const FRAME_COLUMNS = 12;
  const FRAME_COUNT = 72;
  const ACTIVE_FRAME_MS = 50;

  interface Props {
    motion: SpriteMotion;
    walkFrame?: number | null;
    leftward?: boolean;
    width?: number;
    height?: number;
    class?: string;
    active?: boolean;
  }

  let { motion, walkFrame = null, leftward = false, width = 72, height = 144, class: className = '', active = true }: Props = $props();

  let canvas = $state<HTMLCanvasElement | null>(null);
  let spriteName = $derived<SpriteName>(SPRITE_FOR_MOTION[motion] ?? 'idle');
  let controller: { activate: (name: SpriteName) => void; setActive: (on: boolean) => void; paint: () => void } | null = null;
  let activeName: SpriteName | null = null;
  let activeFlag = untrack(() => active);
  let strideFrame = $derived(walkFrame ?? 0);
  let skin = $state<Skin>('cloud');

  $effect(() => {
    if (spriteName !== 'walk') return;
    void strideFrame;
    untrack(() => controller?.paint());
  });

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
    let imageFor: SpriteName | null = null;
    let rig: SkinRig | undefined;
    let pendingRig: Promise<SkinRig> | undefined;
    let requested: Skin = 'cloud';
    let sequence = 0;
    let frameIndex = 0;
    let currentName: SpriteName = spriteName;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let idleRetryCount = 0;
    const cache = new Map<SpriteName, HTMLImageElement>();
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');

    function stopTimer() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }

    function stopRetry() {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
    }

    function paint() {
      stopTimer();
      const usingSkin = Boolean(rig && skin !== 'cloud');
      const readyImage = image && imageFor === currentName ? image : undefined;
      if (!mounted || !isActive || !canvas || (!usingSkin && !readyImage) || document.hidden) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const idle = currentName === 'idle' || (skin === 'cloud' && currentName === 'eye') ? idleFrame(reduced?.matches ? 0 : frameIndex) : null;
      const frame = idle?.index ?? (currentName === 'walk'
        ? (reduced?.matches ? (leftward ? STRIDE : 0) + STRIDE / 2 : strideFrame)
        : reduced?.matches ? 28 : frameIndex % FRAME_COUNT);
      const jumping = currentName === 'jump';
      const columns = jumping ? 6 : FRAME_COLUMNS;
      const index = jumping && reduced?.matches ? 0 : frame;
      const sx = (index % columns) * FRAME_WIDTH;
      const sy = Math.floor(index / columns) * FRAME_HEIGHT;
      ctx.clearRect(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
      if (usingSkin && rig) {
        paintSkin(ctx, rig, skin as Exclude<Skin, 'cloud'>, currentName, index, !!reduced?.matches);
      } else if (readyImage && usesPortrait(currentName, 'cloud')) {
        paintPortrait(ctx, readyImage, 'cloud', currentName, index, !!reduced?.matches);
      } else if (readyImage) {
        ctx.drawImage(readyImage, sx, sy, FRAME_WIDTH, FRAME_HEIGHT, 0, 0, FRAME_WIDTH, FRAME_HEIGHT);
      }
      if (jumping && frameIndex >= 17) return;
      if (!reduced?.matches && currentName !== 'walk') {
        frameIndex++;
        timer = setTimeout(paint, idle?.delay ?? (jumping ? 30 : ACTIVE_FRAME_MS));
      }
    }

    function activate(name: SpriteName) {
      const id = ++sequence;
      stopTimer();
      stopRetry();
      currentName = name;
      frameIndex = 0;
      if (rig && skin !== 'cloud') {
        idleRetryCount = 0;
        paint();
        return;
      }
      const cached = cache.get(name);
      if (cached) {
        image = cached;
        imageFor = name;
        idleRetryCount = 0;
        paint();
        return;
      }
      const img = new Image();
      img.decoding = 'async';
      img.src = usesPortrait(name, 'cloud') ? './ice/skins/cloud.webp' : `./ice/motion/${name === 'eye' ? 'idle' : name}.webp`;
      const ready = typeof img.decode === 'function' ? img.decode() : undefined;
      void Promise.resolve(ready)
        .then(() => {
          if (!mounted || id !== sequence) return;
          cache.set(name, img);
          while (cache.size > 6) {
            const oldest = cache.keys().next().value as SpriteName | undefined;
            if (!oldest) break;
            cache.delete(oldest);
          }
          image = img;
          imageFor = name;
          idleRetryCount = 0;
          frameIndex = 0;
          paint();
        })
        .catch(() => {
          if (!mounted || id !== sequence) return;
          if (name !== 'idle') {
            activate('idle');
            return;
          }
          if (idleRetryCount < 3) {
            const delay = [500, 1500, 3000][idleRetryCount] ?? 3000;
            idleRetryCount++;
            retryTimer = setTimeout(() => {
              retryTimer = null;
              if (mounted && id === sequence) activate('idle');
            }, delay);
          }
        });
    }

    function setActive(on: boolean) {
      if (isActive === on) return;
      isActive = on;
      if (!on) {
        stopTimer();
      } else if (mounted) {
        if (currentName === 'idle') frameIndex = 0;
        paint();
      }
    }

    function onVisibility() {
      if (!document.hidden) {
        if (currentName === 'idle') frameIndex = 0;
        paint();
      } else {
        stopTimer();
      }
    }

    document.addEventListener('visibilitychange', onVisibility);
    reduced?.addEventListener?.('change', paint);
    controller = { activate, setActive, paint };
    activeName = spriteName;
    isActive = activeFlag;
    function changeSkin() {
      const next = preferences().current;
      if (requested === next) return;
      requested = next;
      if (next === 'cloud') {
        skin = next;
        activate(currentName);
        return;
      }
      void (pendingRig ??= loadRig()).then(decoded => {
        if (!mounted || requested !== next) return;
        rig = decoded;
        skin = next;
        activate(currentName);
      }).catch(() => {
        if (!mounted || requested !== next) return;
        requested = skin = 'cloud';
        pendingRig = undefined;
        activate(currentName);
      });
    }
    const stopWatching = watchSkin(changeSkin);
    if (requested === 'cloud') activate(spriteName);

    return () => {
      mounted = false;
      stopWatching();
      controller = null;
      stopTimer();
      stopRetry();
      document.removeEventListener('visibilitychange', onVisibility);
      reduced?.removeEventListener?.('change', paint);
      cache.clear();
      image = undefined;
      imageFor = null;
    };
  });
</script>

<canvas
  bind:this={canvas}
  class="ice-sprite {className}"
  data-sprite={spriteName}
  data-skin={skin}
  data-direction={spriteName === 'walk' ? (leftward ? 'left' : 'right') : undefined}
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
