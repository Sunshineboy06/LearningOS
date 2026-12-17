<script lang="ts">
  // Liquid glass component lab (#/lab/glass): every glass primitive on a busy backdrop, so the
  // refraction is visible, plus a draggable lens with live material controls.
  import Icon from '../components/Icon.svelte';
  import GlassButton from '../components/glass/GlassButton.svelte';
  import GlassSearch from '../components/glass/GlassSearch.svelte';
  import GlassSegmented from '../components/glass/GlassSegmented.svelte';
  import GlassSlider from '../components/glass/GlassSlider.svelte';
  import GlassSwitch from '../components/glass/GlassSwitch.svelte';
  import { liquid, liquidSupported } from '../components/glass/liquid';

  const supported = liquidSupported();

  let space = $state<'reading' | 'course' | 'exam'>('reading');
  let focus = $state(true);
  let aloud = $state(false);
  let volume = $state(60);
  let query = $state('');

  // Draggable lens and its material.
  let refraction = $state(34);
  let bezel = $state(30);
  let dispersion = $state(12);
  let blur = $state(6);
  let lensPos = $state({ x: 120, y: 90 });
  let drag: { x: number; y: number; ox: number; oy: number } | null = null;

  function startDrag(e: PointerEvent) {
    drag = { x: e.clientX, y: e.clientY, ox: lensPos.x, oy: lensPos.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function moveDrag(e: PointerEvent) {
    if (!drag) return;
    lensPos = { x: drag.ox + e.clientX - drag.x, y: drag.oy + e.clientY - drag.y };
  }
  function endDrag() {
    drag = null;
  }
  function nudge(e: KeyboardEvent) {
    const step = e.shiftKey ? 20 : 6;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    lensPos = { x: lensPos.x + d[0], y: lensPos.y + d[1] };
  }
</script>

<div class="lab">
  <header class="lab-head">
    <h1>液态玻璃组件</h1>
    <p>
      每个组件都透过真实页面内容：边缘一圈像厚玻璃一样折射，并带一点色散和高光。按住按钮或开关拖一下，会有弹性形变。
      {#if !supported}<strong>当前浏览器不支持折射，正在显示普通毛玻璃效果（桌面版、Chrome、Edge 里能看到完整效果）。</strong>{/if}
    </p>
  </header>

  <!-- A busy backdrop: colour fields, type and stripes, so the bending is easy to see. -->
  <section class="stage" aria-label="演示背景">
    <div class="backdrop" aria-hidden="true">
      <div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div>
      <div class="stripes"></div>
      <p class="big">Learning OS</p>
      <p class="prose">
        Attention is a mechanism that lets a model weigh different parts of its input. 条件概率 P(A|B) 表示在 B 已经发生的前提下 A 发生的概率；
        交换积分次序之前，先画出积分区域。Each query compares itself with every key and mixes the matching values.
        把板书照片、录音和课件拖进来，课后自动合流整理成笔记。
      </p>
    </div>

    <div
      class="lens"
      role="slider"
      tabindex="0"
      aria-label="可拖动的玻璃透镜，方向键移动"
      aria-valuetext={`${Math.round(lensPos.x)}, ${Math.round(lensPos.y)}`}
      aria-valuenow={Math.round(lensPos.x)}
      style:left={`${lensPos.x}px`}
      style:top={`${lensPos.y}px`}
      onpointerdown={startDrag}
      onpointermove={moveDrag}
      onpointerup={endDrag}
      onpointercancel={endDrag}
      onkeydown={nudge}
      use:liquid={{ bezel, refraction, dispersion: dispersion / 100, blur: blur / 10, saturate: 1.7 }}
    ></div>

    <div class="row floating">
      <div class="dock" use:liquid={{ bezel: 16, refraction: 24, blur: 2 }}>
        <button type="button" class="dock-btn" aria-label={aloud ? '暂停朗读' : '朗读'} aria-pressed={aloud} onclick={() => (aloud = !aloud)}>
          <Icon name={aloud ? 'pause' : 'play'} size={16} />
        </button>
        <button type="button" class="dock-btn" aria-label="出题"><Icon name="sparkles" size={16} /></button>
        <button type="button" class="dock-btn" aria-label="收藏"><Icon name="bookmark" size={16} /></button>
        <button type="button" class="dock-btn" aria-label="搜索"><Icon name="search" size={16} /></button>
      </div>
    </div>
  </section>

  <div class="grid">
    <section class="cell">
      <h2>按钮</h2>
      <div class="row">
        <GlassButton>继续阅读</GlassButton>
        <GlassButton material="tinted">开始复习</GlassButton>
        <GlassButton material="tinted" color="#e8553d">删除</GlassButton>
      </div>
      <div class="row">
        <GlassButton size="sm">小</GlassButton>
        <GlassButton size="md">中</GlassButton>
        <GlassButton size="lg">大</GlassButton>
        <GlassButton disabled>不可用</GlassButton>
      </div>
    </section>

    <section class="cell">
      <h2>分段切换</h2>
      <GlassSegmented
        label="空间"
        bind:value={space}
        options={[{ value: 'reading', label: '阅读' }, { value: 'course', label: '课程' }, { value: 'exam', label: '备考' }]}
      />
      <p class="note">透镜会在选项间滑动，移动时被拉长；方向键也能切换。</p>
    </section>

    <section class="cell">
      <h2>开关与滑块</h2>
      <div class="row"><GlassSwitch label="专注模式" bind:checked={focus} /><span>专注模式：{focus ? '开' : '关'}</span></div>
      <div class="row"><GlassSlider label="音量" bind:value={volume} /><span>{volume}</span></div>
    </section>

    <section class="cell">
      <h2>搜索框</h2>
      <GlassSearch label="搜索" placeholder="搜笔记、资料、错题…" bind:value={query} />
    </section>

    <section class="cell wide">
      <h2>卡片</h2>
      <div class="cards">
        <article class="card" use:liquid={{ bezel: 22, refraction: 18, blur: 6 }}>
          <span class="eyebrow">继续上次</span>
          <strong>概率论 · 第 3 讲</strong>
          <p>条件概率与全概率公式，停在第 12 页。</p>
        </article>
        <article class="card lg-frosted" use:liquid={{ bezel: 22, refraction: 18, blur: 10 }}>
          <span class="eyebrow">磨砂款</span>
          <strong>适合放长段文字</strong>
          <p>覆盖更厚，背后的内容只留下颜色，正文更好读。</p>
        </article>
      </div>
    </section>

    <section class="cell wide">
      <h2>调透镜的参数</h2>
      <p class="note">拖动上面那块圆角玻璃看效果，下面的数值会实时作用在它身上。</p>
      <div class="knobs">
        <label><span>折射强度 {refraction}</span><GlassSlider label="折射强度" min={0} max={90} bind:value={refraction} /></label>
        <label><span>折射边宽 {bezel}px</span><GlassSlider label="折射边宽" min={4} max={60} bind:value={bezel} /></label>
        <label><span>色散 {dispersion}%</span><GlassSlider label="色散" min={0} max={80} bind:value={dispersion} /></label>
        <label><span>模糊 {blur / 10}px</span><GlassSlider label="模糊" min={0} max={80} bind:value={blur} /></label>
      </div>
    </section>
  </div>
</div>

<style>
  .lab { max-width: 1080px; margin: 0 auto; padding: 24px 24px 80px; }
  .lab-head h1 { font-size: 28px; margin: 0 0 6px; }
  .lab-head p { color: var(--ink-2); line-height: 1.7; margin: 0 0 18px; max-width: 760px; }
  .lab-head strong { display: block; margin-top: 6px; color: var(--danger, #b42318); font-weight: 600; }

  .stage {
    position: relative;
    height: 340px;
    border-radius: 28px;
    overflow: hidden;
    margin-bottom: 24px;
    box-shadow: inset 0 0 0 1px var(--glass-edge);
  }
  .backdrop { position: absolute; inset: 0; background: linear-gradient(135deg, #f6efe4, #dceaf8); }
  .blob { position: absolute; border-radius: 50%; filter: blur(2px); }
  .b1 { width: 320px; height: 320px; left: -60px; top: -80px; background: radial-gradient(circle at 35% 35%, #ff9a6b, #e8553d); }
  .b2 { width: 260px; height: 260px; right: 80px; top: 40px; background: radial-gradient(circle at 40% 40%, #7cc4ff, #2b6fe0); }
  .b3 { width: 220px; height: 220px; left: 42%; bottom: -90px; background: radial-gradient(circle at 40% 40%, #b8f0a0, #2f9e5a); }
  .stripes {
    position: absolute;
    inset: 0;
    background: repeating-linear-gradient(90deg, rgba(20, 30, 50, 0.16) 0 2px, transparent 2px 22px);
    mask-image: linear-gradient(180deg, transparent 0%, #000 30%, #000 70%, transparent 100%);
  }
  .big {
    position: absolute;
    left: 28px;
    top: 30px;
    margin: 0;
    font-size: 84px;
    font-weight: 800;
    letter-spacing: -0.03em;
    color: #13233d;
  }
  .prose {
    position: absolute;
    left: 28px;
    right: 28px;
    bottom: 90px;
    margin: 0;
    font-size: 15px;
    line-height: 1.8;
    color: #13233d;
  }
  .lens {
    position: absolute;
    width: 220px;
    height: 120px;
    border-radius: 60px;
    cursor: grab;
    touch-action: none;
    --lg-tint: color-mix(in srgb, #ffffff 6%, transparent);
  }
  .lens:active { cursor: grabbing; }
  .lens:focus-visible { outline: 2px solid var(--color-cyan, #2b8cff); outline-offset: 4px; }

  .floating { position: absolute; left: 0; right: 0; bottom: 18px; justify-content: center; }
  .dock { display: flex; gap: 4px; padding: 6px; border-radius: 999px; }
  .dock-btn {
    width: 40px;
    height: 40px;
    border: 0;
    border-radius: 50%;
    background: none;
    color: var(--ink);
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .dock-btn:hover, .dock-btn[aria-pressed='true'] { background: color-mix(in srgb, #ffffff 40%, transparent); }
  .dock-btn:focus-visible { outline: 2px solid var(--color-cyan, #2b8cff); outline-offset: 1px; }

  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
  .cell {
    padding: 20px;
    border-radius: 22px;
    border: 1px solid var(--glass-edge);
    /* Colour and fine stripes behind every demo, so each glass surface has something to bend. */
    background:
      radial-gradient(circle at 88% 18%, #ffb38a 0 16%, transparent 17%),
      radial-gradient(circle at 8% 92%, #8fc8ff 0 20%, transparent 21%),
      radial-gradient(circle at 60% 110%, #b8f0a0 0 18%, transparent 19%),
      repeating-linear-gradient(90deg, rgba(20, 30, 50, 0.07) 0 2px, transparent 2px 16px),
      linear-gradient(120deg, #fdf3e7, #e3efff);
  }
  .cell h2, .cell .note, .cell span { color: #13233d; }
  .cell.wide { grid-column: 1 / -1; }
  .cell h2 { font-size: 16px; margin: 0 0 14px; }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-bottom: 12px; }
  .note { font-size: 13px; color: var(--ink-3); margin: 10px 0 0; }
  .cards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
    padding: 22px;
    border-radius: 20px;
    background:
      radial-gradient(circle at 20% 30%, #ffb38a 0 18%, transparent 19%),
      radial-gradient(circle at 75% 60%, #8fc8ff 0 22%, transparent 23%),
      repeating-linear-gradient(45deg, rgba(20, 30, 50, 0.08) 0 2px, transparent 2px 14px),
      linear-gradient(120deg, #fdf3e7, #e3efff);
  }
  .card { display: flex; flex-direction: column; gap: 6px; padding: 20px; border-radius: 22px; }
  .card strong { font-size: 17px; color: var(--ink); }
  .card p { margin: 0; color: var(--ink-2); line-height: 1.6; }
  .eyebrow { font-size: 12px; color: var(--ink-3); }
  .knobs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 24px; margin-top: 12px; }
  .knobs label { display: flex; flex-direction: column; gap: 2px; font-size: 13px; color: var(--ink-2); }
  @media (max-width: 760px) {
    .grid, .cards, .knobs { grid-template-columns: minmax(0, 1fr); }
    .big { font-size: 56px; }
  }
</style>
