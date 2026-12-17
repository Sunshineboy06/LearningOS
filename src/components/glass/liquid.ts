// Liquid glass material for Svelte: `use:liquid={{ ... }}` on any element.
//
// How it looks like glass: the element's backdrop is run through an SVG filter. A displacement
// map, generated per size, bends the backdrop only inside a rim ("bezel") along the rounded
// edge, the way a thick glass edge refracts. The red, green and blue channels are bent by
// slightly different amounts (dispersion), then a little blur and extra saturation follow.
// A specular rim and an optional tint are plain CSS (see glass.css).
//
// The refraction needs `backdrop-filter: url(#filter)`, which only Chromium renders (the
// desktop app's WebView2, Chrome, Edge). Elsewhere the element falls back to frosted glass.
// Visual reference: Liquid Glass UI by bilalgursen (MIT); no code from it is used here.

export interface LiquidOptions {
  /** Corner radius in px. Default: the element's computed top-left radius. */
  radius?: number;
  /** Width of the refracting rim in px. Default 18. */
  bezel?: number;
  /** How far the rim bends the backdrop, in px. Default 26. */
  refraction?: number;
  /** Colour split at the rim, 0–1. Default 0.18. */
  dispersion?: number;
  /** Backdrop blur in px. Default 1.2 (clear glass); frosted panels use more. */
  blur?: number;
  /** Backdrop saturation multiplier. Default 1.5. */
  saturate?: number;
  /** Squash and stretch toward the pointer while pressed. Default false. */
  elastic?: boolean;
}

const DEFAULTS = { bezel: 18, refraction: 26, dispersion: 0.18, blur: 1.2, saturate: 1.5 };
const SVG_NS = 'http://www.w3.org/2000/svg';

let supported: boolean | undefined;

/** True when this browser renders SVG filters in backdrop-filter (Chromium). */
export function liquidSupported(): boolean {
  if (supported !== undefined) return supported;
  if (typeof navigator === 'undefined' || typeof CSS === 'undefined') return (supported = false);
  const ua = navigator.userAgent;
  const chromium = /Chrome\/|Chromium\//.test(ua) && !/Firefox\//.test(ua);
  return (supported = chromium && CSS.supports('backdrop-filter', 'url(#x)'));
}

function reducedMotion(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// ---------- displacement maps ----------

const mapCache = new Map<string, string>();

/**
 * PNG data URL: red = horizontal shift, green = vertical shift, 128 = none. Inside the rim the
 * backdrop is sampled from further in, strongest at the very edge and easing off inward.
 */
function displacementMap(w: number, h: number, radius: number, bezel: number): string {
  const key = `${w}x${h}r${radius}b${bezel}`;
  const hit = mapCache.get(key);
  if (hit) return hit;
  // Rims are smooth, so a reduced map stretched by feImage looks the same and is far cheaper.
  const k = Math.min(1, 320 / Math.max(w, h));
  const mw = Math.max(2, Math.round(w * k));
  const mh = Math.max(2, Math.round(h * k));
  const canvas = document.createElement('canvas');
  canvas.width = mw;
  canvas.height = mh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const img = ctx.createImageData(mw, mh);
  const r = Math.min(radius, w / 2, h / 2);
  const hx = w / 2 - r;
  const hy = h / 2 - r;
  for (let j = 0; j < mh; j++) {
    for (let i = 0; i < mw; i++) {
      const px = (i + 0.5) / k - w / 2;
      const py = (j + 0.5) / k - h / 2;
      const qx = Math.abs(px) - hx;
      const qy = Math.abs(py) - hy;
      // Signed distance to the rounded rectangle (negative inside) and its outward normal.
      let nx: number;
      let ny: number;
      let sd: number;
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy) || 1;
        sd = len - r;
        nx = qx / len;
        ny = qy / len;
      } else if (qx > qy) {
        sd = qx - r;
        nx = 1;
        ny = 0;
      } else {
        sd = qy - r;
        nx = 0;
        ny = 1;
      }
      nx *= Math.sign(px) || 1;
      ny *= Math.sign(py) || 1;
      const depth = -sd; // distance in from the edge
      let f = 0;
      if (depth > 0 && depth < bezel) {
        const t = 1 - depth / bezel;
        f = t * t * (3 - 2 * t); // smoothstep: steep at the edge, flat toward the centre
      }
      const o = (j * mw + i) * 4;
      img.data[o] = Math.round(128 - nx * f * 127);
      img.data[o + 1] = Math.round(128 - ny * f * 127);
      img.data[o + 2] = 128;
      img.data[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const url = canvas.toDataURL('image/png');
  if (mapCache.size > 48) mapCache.delete(mapCache.keys().next().value as string);
  mapCache.set(key, url);
  return url;
}

// ---------- SVG filters ----------

let defs: SVGDefsElement | null = null;
const filters = new Map<string, { el: SVGFilterElement; users: number }>();
let seq = 0;

function defsRoot(): SVGDefsElement {
  if (defs && defs.isConnected) return defs;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
  defs = document.createElementNS(SVG_NS, 'defs');
  svg.appendChild(defs);
  document.body.appendChild(svg);
  return defs;
}

function prim(parent: Element, tag: string, attrs: Record<string, string | number>) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent.appendChild(el);
  return el;
}

const CHANNEL = {
  r: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
  g: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
  b: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0'
};

function buildFilter(id: string, w: number, h: number, map: string, o: Required<Omit<LiquidOptions, 'radius' | 'elastic'>>) {
  const f = document.createElementNS(SVG_NS, 'filter') as SVGFilterElement;
  f.id = id;
  for (const [k, v] of Object.entries({
    x: 0, y: 0, width: w, height: h, filterUnits: 'userSpaceOnUse',
    primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB'
  })) f.setAttribute(k, String(v));
  prim(f, 'feImage', { href: map, x: 0, y: 0, width: w, height: h, preserveAspectRatio: 'none', result: 'map' });
  prim(f, 'feGaussianBlur', { in: 'SourceGraphic', stdDeviation: o.blur, result: 'soft' });
  const scales = [o.refraction, o.refraction * (1 - o.dispersion * 0.5), o.refraction * (1 - o.dispersion)];
  (['r', 'g', 'b'] as const).forEach((c, i) => {
    prim(f, 'feDisplacementMap', { in: 'soft', in2: 'map', scale: scales[i], xChannelSelector: 'R', yChannelSelector: 'G', result: 'd' + c });
    prim(f, 'feColorMatrix', { in: 'd' + c, type: 'matrix', values: CHANNEL[c], result: c });
  });
  prim(f, 'feBlend', { in: 'r', in2: 'g', mode: 'screen', result: 'rg' });
  prim(f, 'feBlend', { in: 'rg', in2: 'b', mode: 'screen', result: 'rgb' });
  prim(f, 'feColorMatrix', { in: 'rgb', type: 'saturate', values: o.saturate });
  return f;
}

function acquireFilter(w: number, h: number, radius: number, o: Required<Omit<LiquidOptions, 'radius' | 'elastic'>>): string {
  const key = [w, h, radius, o.bezel, o.refraction, o.dispersion, o.blur, o.saturate].join('|');
  const hit = filters.get(key);
  if (hit) {
    hit.users++;
    return hit.el.id;
  }
  const map = displacementMap(w, h, radius, o.bezel);
  const el = buildFilter(`lg-${++seq}`, w, h, map, o);
  defsRoot().appendChild(el);
  filters.set(key, { el, users: 1 });
  return el.id;
}

function releaseFilter(id: string) {
  for (const [key, entry] of filters) {
    if (entry.el.id !== id) continue;
    if (--entry.users <= 0) {
      entry.el.remove();
      filters.delete(key);
    }
    return;
  }
}

// ---------- the action ----------

export function liquid(node: HTMLElement, initial: LiquidOptions = {}) {
  let opts = initial;
  let filterId = '';
  let frame = 0;
  let lastKey = '';
  node.classList.add('lg');
  const capable = liquidSupported();
  node.classList.toggle('lg-fallback', !capable);

  function apply() {
    frame = 0;
    if (!capable) return;
    const w = Math.round(node.offsetWidth / 2) * 2;
    const h = Math.round(node.offsetHeight / 2) * 2;
    if (w < 4 || h < 4) return;
    const radius = opts.radius ?? (parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0);
    const o = { ...DEFAULTS, ...opts };
    const bezel = Math.min(o.bezel, w / 2, h / 2);
    const params = { bezel, refraction: o.refraction, dispersion: o.dispersion, blur: o.blur, saturate: o.saturate };
    const key = [w, h, radius, ...Object.values(params)].join('|');
    if (key === lastKey) return;
    lastKey = key;
    const next = acquireFilter(w, h, Math.round(radius), params);
    if (filterId) releaseFilter(filterId);
    filterId = next;
    node.style.setProperty('--lg-filter', `url(#${filterId})`);
  }

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(apply);
  };
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
  ro?.observe(node);
  schedule();

  // Elastic press: lean toward the pointer and squash a little, spring back on release.
  let pressed = false;
  let sx = 0;
  let sy = 0;
  function onDown(e: PointerEvent) {
    if (!opts.elastic || reducedMotion()) return;
    pressed = true;
    sx = e.clientX;
    sy = e.clientY;
    node.classList.add('lg-pressed');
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
    for (const p of ['--lg-dx', '--lg-dy', '--lg-sx', '--lg-sy']) node.style.removeProperty(p);
  }
  node.addEventListener('pointerdown', onDown);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  return {
    update(next: LiquidOptions = {}) {
      opts = next;
      lastKey = '';
      schedule();
    },
    destroy() {
      if (frame) cancelAnimationFrame(frame);
      ro?.disconnect();
      node.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (filterId) releaseFilter(filterId);
      node.classList.remove('lg', 'lg-fallback', 'lg-pressed');
      node.style.removeProperty('--lg-filter');
    }
  };
}
