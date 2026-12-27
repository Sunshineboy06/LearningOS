// Lightweight glass action: plain CSS frosted glass with optional press elasticity.
// SVG backdrop refraction (url(#filter) on every control) is intentionally not used: on the
// desktop WebView it re-filtered the backdrop for every glass element and made pages janky.

export interface LiquidOptions {
  /** Corner radius in px. Kept for API compatibility; CSS owns the radius. */
  radius?: number;
  /** Kept for API compatibility. */
  bezel?: number;
  /** Kept for API compatibility. */
  refraction?: number;
  /** Kept for API compatibility. */
  dispersion?: number;
  /** Kept for API compatibility. */
  blur?: number;
  /** Kept for API compatibility. */
  saturate?: number;
  /** Squash and stretch toward the pointer while pressed. Default false. */
  elastic?: boolean;
}

export function liquidSupported(): boolean {
  return typeof CSS !== 'undefined' && (CSS.supports?.('backdrop-filter', 'blur(1px)') || CSS.supports?.('-webkit-backdrop-filter', 'blur(1px)')) === true;
}

function reducedMotion(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function liquid(node: HTMLElement, initial: LiquidOptions = {}) {
  let opts = initial;
  node.classList.add('lg');
  node.classList.toggle('lg-fallback', !liquidSupported());

  let pressed = false;
  let listening = false;
  let sx = 0;
  let sy = 0;

  function bindGlobal() {
    if (listening || typeof window === 'undefined') return;
    listening = true;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onUp);
  }

  function unbindGlobal() {
    if (!listening) return;
    listening = false;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    window.removeEventListener('blur', onUp);
  }

  function clearPressStyles() {
    for (const p of ['--lg-dx', '--lg-dy', '--lg-sx', '--lg-sy']) node.style.removeProperty(p);
  }

  function onDown(e: PointerEvent) {
    if (!opts.elastic || reducedMotion()) return;
    pressed = true;
    sx = e.clientX;
    sy = e.clientY;
    node.classList.add('lg-pressed');
    bindGlobal();
  }
  function onMove(e: PointerEvent) {
    if (!pressed) return;
    const dx = Math.max(-1, Math.min(1, (e.clientX - sx) / 60));
    const dy = Math.max(-1, Math.min(1, (e.clientY - sy) / 60));
    const stretch = Math.hypot(dx, dy) * 0.06;
    const horizontal = Math.abs(dx) >= Math.abs(dy);
    node.style.setProperty('--lg-dx', `${dx * 6}px`);
    node.style.setProperty('--lg-dy', `${dy * 6}px`);
    node.style.setProperty('--lg-sx', String(1 + (horizontal ? stretch : -stretch / 2)));
    node.style.setProperty('--lg-sy', String(1 + (horizontal ? -stretch / 2 : stretch)));
  }
  function onUp() {
    if (!pressed) return;
    pressed = false;
    node.classList.remove('lg-pressed');
    clearPressStyles();
    unbindGlobal();
  }

  node.addEventListener('pointerdown', onDown);

  return {
    update(next: LiquidOptions = {}) {
      opts = next;
    },
    destroy() {
      node.removeEventListener('pointerdown', onDown);
      pressed = false;
      clearPressStyles();
      unbindGlobal();
      node.classList.remove('lg', 'lg-fallback', 'lg-pressed');
    }
  };
}