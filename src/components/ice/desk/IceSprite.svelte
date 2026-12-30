<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { STRIDE } from './petGait';
  import { preferences, watchSkin, type Skin } from './petSkin';
  import { watchScene, type Scene } from './sceneSkin';
  import { paintPuffs, paintScene, StudyPlayer, type SpriteName } from './studyMotion';
  import { paintPortrait, usesPortrait, loadRig, paintSkin, type SkinRig } from './skinMotion';
  import { idleFrame } from './petIdle';
  import type { IceDeskMotion } from '../../../lib';

  type SpriteMotion = IceDeskMotion | 'hello' | 'eye' | 'walk' | 'jump' | 'signature';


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
    celebrate: 'celebrate',
    signature: 'signature'
  };

  const FRAME_WIDTH = 144;
  const FRAME_HEIGHT = 288;
  const FRAME_COLUMNS = 12;
  const FRAME_COUNT = 72;
  const ACTIVE_FRAME_MS = 50;

  interface Props {
    motion: SpriteMotion;
    gazeTarget?: { point?: { x:number; y:number } };
    walkFrame?: number | null;
    leftward?: boolean;
    width?: number;
    height?: number;
    class?: string;
    active?: boolean;
  }

  let { motion, gazeTarget, walkFrame = null, leftward = false, width = 72, height = 144, class: className = '', active = true }: Props = $props();

  let canvas = $state<HTMLCanvasElement | null>(null);
  let spriteName = $derived<SpriteName>(SPRITE_FOR_MOTION[motion] ?? 'idle');
  let controller: { activate: (name: SpriteName) => void; setActive: (on: boolean) => void; paint: () => void } | null = null;
  let activeName: SpriteName | null = null;
  let activeFlag = untrack(() => active);
  let strideFrame = $derived(walkFrame ?? 0);
  type Outfit = Skin | NonNullable<Scene>;
  let skin = $state<Outfit>('cloud');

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
    let requested: Outfit = 'cloud';
    let scene: Scene = null;
    let portrait: HTMLImageElement | undefined;
    let player = new StudyPlayer();
    let folded: HTMLImageElement | undefined;
    let quarter: HTMLImageElement | undefined;
    let profile: HTMLImageElement | undefined;
    let outgoing: HTMLCanvasElement | undefined;
    let changedAt = -Infinity;
    let hasFrame = false;
    let revision = 0;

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

    function resolveName(name: SpriteName): SpriteName {
    if (name !== 'signature') return name;
    if (portrait || skin === 'cloud') return 'idle';
    return 'signature';
  }

  function paint() {
      stopTimer();
      const usingSkin = Boolean(portrait || (rig && skin !== 'cloud'));
      const shown = resolveName(currentName);
      const readyImage = image && imageFor === shown ? image : undefined;
      if (!mounted || !isActive || !canvas || (!usingSkin && !readyImage) || document.hidden) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const idle = shown === 'idle' || (skin === 'cloud' && shown === 'eye') ? idleFrame(reduced?.matches ? 0 : frameIndex) : null;
      const signature = shown === 'signature';
      const frame = idle?.index ?? (shown === 'walk'
        ? (reduced?.matches ? (leftward ? STRIDE : 0) + STRIDE / 2 : strideFrame)
        : reduced?.matches ? 28 : frameIndex % (signature ? 60 : FRAME_COUNT));
      const jumping = shown === 'jump';
      const columns = jumping ? 6 : FRAME_COLUMNS;
      const index = jumping && reduced?.matches ? 0 : frame;
      const sx = (index % columns) * FRAME_WIDTH;
      const sy = Math.floor(index / columns) * FRAME_HEIGHT;
      const elapsed = reduced?.matches ? Infinity : performance.now() - changedAt;
      const changing = !!outgoing && elapsed < 820;
      ctx.clearRect(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
      hasFrame = true;
      if (outgoing && elapsed < 350) {
        const dip = 13 * Math.sin(Math.PI * elapsed / 420) ** 2;
        ctx.save();
        ctx.globalAlpha = Math.min(1, (350 - elapsed) / 120);
        ctx.drawImage(outgoing, 0, dip, FRAME_WIDTH, FRAME_HEIGHT - dip);
        ctx.restore();
        paintPuffs(ctx, elapsed);
        timer = setTimeout(paint, 25);
        return;
      }
      ctx.globalAlpha = changing ? Math.min(1, (elapsed - 350) / 125) : 1;
      let studyFrame: number | undefined;
      if (portrait && (skin === 'reading' || skin === 'coach')) {
        player.pointer = gazeTarget?.point;
        const sceneMotion = player.hoverMotion(shown);
        studyFrame = player.tick(sceneMotion,performance.now(),index);
        paintScene(ctx, portrait, skin, sceneMotion, studyFrame, !!reduced?.matches, elapsed, profile, player);
      } else if (usingSkin && rig) {
        paintSkin(ctx, rig, skin as Exclude<Skin, 'cloud'>, shown, index, !!reduced?.matches);
      } else if (readyImage && usesPortrait(shown, 'cloud')) {
        paintPortrait(ctx, readyImage, 'cloud', shown, index, !!reduced?.matches);
      } else if (readyImage) {
        ctx.drawImage(readyImage, sx, sy, FRAME_WIDTH, FRAME_HEIGHT, 0, 0, FRAME_WIDTH, FRAME_HEIGHT);
      }
      ctx.globalAlpha = 1;
      if (changing) paintPuffs(ctx, elapsed);
      else outgoing = undefined;
      const advancing = shown !== 'walk' && !(jumping && (studyFrame ?? frameIndex) >= 17);
      if (!reduced?.matches && (advancing || changing)) {
        if (advancing) frameIndex++;
        const interval = portrait
          ? (shown === 'idle' && player.age > 1500 ? 50 : 30)
          : idle?.delay ?? (jumping ? 30 : ACTIVE_FRAME_MS);
        timer = setTimeout(paint, changing ? 35 : interval);
      }
    }

    function activate(name: SpriteName) {
      const id = ++sequence;
      stopTimer();
      stopRetry();
      currentName = name;
      frameIndex = 0;
      const shown = resolveName(name);
      if (shown === 'signature') {
        if (rig && skin !== 'cloud') paint();
        return;
      }
      if (portrait || (rig && skin !== 'cloud')) {
        idleRetryCount = 0;
        paint();
        return;
      }
      const cached = cache.get(shown);
      if (cached) {
        image = cached;
        imageFor = shown;
        idleRetryCount = 0;
        paint();
        return;
      }
      const img = new Image();
      img.decoding = 'async';
      img.src = usesPortrait(shown, 'cloud') ? './ice/skins/cloud.webp' : `./ice/motion/${shown === 'eye' ? 'idle' : shown}.webp`;
      const ready = typeof img.decode === 'function' ? img.decode() : undefined;
      void Promise.resolve(ready)
        .then(() => {
          if (!mounted || id !== sequence) return;
          cache.set(shown, img);
          while (cache.size > 6) {
            const oldest = cache.keys().next().value as SpriteName | undefined;
            if (!oldest) break;
            cache.delete(oldest);
          }
          image = img;
          imageFor = shown;
          idleRetryCount = 0;
          frameIndex = 0;
          paint();
        })
        .catch(() => {
          if (!mounted || id !== sequence) return;
          if (shown !== 'idle') {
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
        if (resolveName(currentName) === 'idle') frameIndex = 0;
        paint();
      }
    }

    function onVisibility() {
      if (!document.hidden) {
        if (resolveName(currentName) === 'idle') frameIndex = 0;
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
    async function changeSkin() {
      const next = scene ?? preferences().choice;
      if (requested === next) return;
      requested = next;
      const id = ++revision;
      if (skin === next) return;
      let art: HTMLImageElement | undefined;
      try {
        if (next === 'reading' || next === 'coach') {
          art = new Image();
          art.src = './ice/skins/study-parts.webp';
          const ready = art.decode();
          if (!folded) {
            const arms=new Image();
            arms.src='./ice/skins/study-arms.webp';
            void arms.decode().then(() => {
              if (mounted) folded=player.folded=arms;
            }).catch(() => { /* The articulated sleeves remain available. */ });
          }
          if (!quarter) {
            const turn = new Image();
            turn.src = './ice/skins/study-turn.webp';
            void turn.decode().then(() => {
              if (mounted) quarter = player.quarter = turn;
            }).catch(() => { /* Use the procedural turn without this sheet. */ });
          }
          if (!profile) {
            const side = new Image();
            side.src = './ice/skins/study-profile.webp';
            void side.decode().then(() => {
              if (!mounted) return;
              profile = side;
              if (portrait && currentName === 'walk') paint();
            }).catch(() => { /* Keep the front-facing gait if this optional sheet fails. */ });
          }
          await ready;
        } else if (next !== 'cloud') {
          rig = await (pendingRig ??= loadRig());
        }
      } catch {
        if (!mounted || revision !== id) return;
        if (art) {
          scene = null;
          void changeSkin();
          return;
        }
        pendingRig = undefined;
        requested = skin = 'cloud';
        portrait = undefined;
        activate(currentName);
        return;
      }
      if (!mounted || revision !== id) return;
      changedAt = -Infinity;
      outgoing = undefined;
      if (canvas && hasFrame && isActive && !document.hidden && !reduced?.matches && (portrait || art)) {
        outgoing = document.createElement('canvas');
        outgoing.width = FRAME_WIDTH;
        outgoing.height = FRAME_HEIGHT;
        outgoing.getContext('2d')?.drawImage(canvas, 0, 0);
        changedAt = performance.now();
      }
      player = new StudyPlayer();
      player.quarter = quarter;
      player.folded = folded;
      portrait = art;
      skin = next;
      activate(currentName);
    }
    const stopScene = watchScene(value => { scene = value; void changeSkin(); });
    const stopWatching = watchSkin(changeSkin);
    if (requested === 'cloud') activate(spriteName);

    return () => {
      mounted = false;
      stopWatching();
      stopScene?.();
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
