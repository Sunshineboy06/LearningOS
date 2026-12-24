// Pure static figure renderers (safe inline SVG strings) for handouts and PDF output.
// No scripts, external resources or DOM APIs: works anywhere renderPrintableHtml runs.

import {
  cleanDiagramLabel,
  clipDiagramEdgeEndpoints,
  compileDiagramExpression,
  formatDiagramNumber,
  interpolateDiagramText,
  layoutDiagramGraph,
  parseDiagramSpec,
  sampleDiagramVectorField,
  type DiagramColor,
  type DiagramElement,
  type DiagramSpec
} from './diagram';
import {
  parseScene3DSpec,
  renderScene3DSvgString,
  scene3DCameraForStep,
  scene3DParamsForStep,
  scene3DVisibleIdsForStep,
  type Scene3DSpec
} from './scene3d';

const STATIC_PALETTE: Record<DiagramColor, string> = {
  accent: '#2f7d65',
  blue: '#2f6fb0',
  green: '#2c7a5b',
  red: '#b42318',
  orange: '#b7791f',
  purple: '#6b4fa0',
  gray: '#667085'
};

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function num(value: number): string {
  return (Math.round(value * 10) / 10).toFixed(1);
}

function pointsAttr(points: Array<[number, number]>): string {
  return points.map(([x, y]) => `${num(x)},${num(y)}`).join(' ');
}

function arrowHead(a: [number, number], b: [number, number], color: string, size = 7): string {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return '';
  const ux = dx / len;
  const uy = dy / len;
  const left: [number, number] = [b[0] - ux * size - uy * size * 0.45, b[1] - uy * size + ux * size * 0.45];
  const right: [number, number] = [b[0] - ux * size + uy * size * 0.45, b[1] - uy * size - ux * size * 0.45];
  return `<polygon points="${pointsAttr([b, left, right])}" fill="${esc(color)}" />`;
}

function compareLabelBoxes(
  a: { x1: number; y1: number; x2: number; y2: number },
  b: { x1: number; y1: number; x2: number; y2: number }
): boolean {
  return a.x1 < b.x2 + 2 && a.x2 + 2 > b.x1 && a.y1 < b.y2 + 2 && a.y2 + 2 > b.y1;
}

/** Renders one validated 2D diagram into a standalone SVG string. */
export interface StaticDiagramSvgOptions {
  width?: number;
  height?: number;
  stepIndex?: number;
  params?: Record<string, number>;
  hideLabels?: boolean;
  palette?: Partial<Record<DiagramColor, string>>;
}

export function renderDiagramSvgString(spec: DiagramSpec, options: StaticDiagramSvgOptions = {}): string {
  const W = options.width ?? 480;
  const H = options.height ?? 330;
  const palette = { ...STATIC_PALETTE, ...(options.palette ?? {}) };
  const rawStep = options.stepIndex ?? 0;
  const overview = rawStep < 0;
  const stepIndex = overview ? -1 : Math.max(0, Math.min(spec.steps.length - 1, rawStep));
  const params: Record<string, number> = { ...Object.fromEntries(spec.params.map((p) => [p.id, p.value])), ...(options.params ?? {}) };
  if (!overview) {
    for (let i = 0; i <= stepIndex && i < spec.steps.length; i++) {
      const step = spec.steps[i];
      if (step.params) Object.assign(params, step.params);
    }
  }
  const cache = new Map<string, (scope: Record<string, number>) => number>();
  const ev = (expr: number | string | undefined, extra: Record<string, number> = {}): number => {
    if (expr === undefined) return NaN;
    if (typeof expr === 'number') return Number.isFinite(expr) ? expr : NaN;
    const scope = { ...params, ...extra };
    const key = Object.keys(scope).sort().join(',') + '|' + expr;
    let fn = cache.get(key);
    if (!fn) {
      try {
        fn = compileDiagramExpression(expr, Object.keys(scope));
        cache.set(key, fn);
      } catch {
        return NaN;
      }
    }
    try {
      const value = fn(scope);
      return Number.isFinite(value) ? value : NaN;
    } catch {
      return NaN;
    }
  };
  const textOf = (template: string): string => interpolateDiagramText(template, (expr) => ev(expr));

  const hasVisibility = spec.steps.some((step) => step.show?.length || step.hide?.length);
  const visible = (() => {
    if (!hasVisibility || overview) return null;
    const ids = new Set<string>();
    for (const el of spec.elements) if (el.id) ids.add(el.id);
    for (let i = 0; i <= stepIndex && i < spec.steps.length; i++) {
      for (const id of spec.steps[i].hide ?? []) ids.delete(id);
      for (const id of spec.steps[i].show ?? []) ids.add(id);
    }
    return ids;
  })();
  let labelsHidden = false;
  if (options.hideLabels !== undefined) labelsHidden = options.hideLabels;
  else {
    labelsHidden = Boolean(spec.hideLabels);
    if (!overview) {
      for (let i = 0; i <= stepIndex && i < spec.steps.length; i++) {
        if (spec.steps[i].hideLabels !== undefined) labelsHidden = Boolean(spec.steps[i].hideLabels);
      }
    }
  }

  const isGraph = spec.type === 'graph';
  const pad = isGraph ? { l: 24, r: 24, t: 22, b: 22 } : { l: 44, r: 18, t: 22, b: 34 };
  const availW = W - pad.l - pad.r;
  const availH = H - pad.t - pad.b;
  const view = spec.view;
  let left = pad.l;
  let top = pad.t;
  let width = availW;
  let height = availH;
  let scaleX = availW / (view.xMax - view.xMin);
  let scaleY = availH / (view.yMax - view.yMin);
  if (view.equalAspect) {
    const scale = Math.min(scaleX, scaleY);
    width = (view.xMax - view.xMin) * scale;
    height = (view.yMax - view.yMin) * scale;
    left = pad.l + (availW - width) / 2;
    top = pad.t + (availH - height) / 2;
    scaleX = scale;
    scaleY = scale;
  }
  const sx = (x: number) => left + (x - view.xMin) * scaleX;
  const sy = (y: number) => top + height - (y - view.yMin) * scaleY;

  const parts: string[] = [];
  const labels: Array<{ x: number; y: number; text: string; color?: string; size: number; weight: number; anchor: 'start' | 'middle' | 'end'; fixed?: boolean }> = [];
  const addLabel = (
    x: number,
    y: number,
    value: string,
    opts: { color?: string; size?: number; weight?: number; anchor?: 'start' | 'middle' | 'end'; fixed?: boolean } = {}
  ) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const display = cleanDiagramLabel(value, 16);
    labels.push({ x, y, text: labelsHidden ? '？' : display, color: opts.color, size: opts.size ?? 11, weight: opts.weight ?? 500, anchor: opts.anchor ?? 'start', fixed: opts.fixed });
  };
  const paletteColor = (color: DiagramColor | undefined, fallback: DiagramColor = 'accent') => palette[color ?? fallback];

  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" rx="10" fill="#ffffff" />`);

  let nodePositions = new Map<string, { x: number; y: number; shape: 'circle' | 'box'; color: string; label: string; state?: 'mastered' | 'learning' | 'weak' }>();
  if (isGraph) {
    const nodes = spec.elements.filter((el): el is Extract<DiagramElement, { kind: 'node' }> => el.kind === 'node');
    const edges = spec.elements.filter((el): el is Extract<DiagramElement, { kind: 'edge' }> => el.kind === 'edge');
    const auto = layoutDiagramGraph(nodes, edges);
    nodes.forEach((node) => {
      const fallback = auto.get(node.id) ?? { x: 50, y: 50 };
      nodePositions.set(node.id, {
        x: node.x === undefined ? fallback.x : ev(node.x),
        y: node.y === undefined ? fallback.y : ev(node.y),
        shape: node.shape ?? 'box',
        color: node.color ?? 'accent',
        label: textOf(node.label),
        state: node.state
      });
    });
  } else {
    const gridColor = '#d9ddd7';
    if (view.grid) {
      for (let i = 1; i <= 3; i++) {
        const t = i / 4;
        parts.push(`<line x1="${num(left + width * t)}" y1="${num(top)}" x2="${num(left + width * t)}" y2="${num(top + height)}" stroke="${gridColor}" stroke-width="0.7" opacity="0.55" />`);
        parts.push(`<line x1="${num(left)}" y1="${num(top + height * t)}" x2="${num(left + width)}" y2="${num(top + height * t)}" stroke="${gridColor}" stroke-width="0.7" opacity="0.55" />`);
      }
    }
    const showZeroX = view.yMin <= 0 && view.yMax >= 0;
    const showZeroY = view.xMin <= 0 && view.xMax >= 0;
    const axisColor = '#667085';
    const yAxisX = showZeroY ? sx(0) : left;
    const xAxisY = showZeroX ? sy(0) : top + height;
    parts.push(`<line x1="${num(yAxisX)}" y1="${num(top)}" x2="${num(yAxisX)}" y2="${num(top + height)}" stroke="${axisColor}" stroke-width="1" />`);
    parts.push(`<line x1="${num(left)}" y1="${num(xAxisY)}" x2="${num(left + width)}" y2="${num(xAxisY)}" stroke="${axisColor}" stroke-width="1" />`);
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const px = left + width * t;
      const py = top + height * (1 - t);
      parts.push(`<line x1="${num(px)}" y1="${num(xAxisY - 3)}" x2="${num(px)}" y2="${num(xAxisY + 3)}" stroke="${axisColor}" stroke-width="1" />`);
      parts.push(`<line x1="${num(yAxisX - 3)}" y1="${num(py)}" x2="${num(yAxisX + 3)}" y2="${num(py)}" stroke="${axisColor}" stroke-width="1" />`);
      if (spec.density === 'detailed') {
        addLabel(px, xAxisY + 13, formatDiagramNumber(view.xMin + (view.xMax - view.xMin) * t), { anchor: 'middle', color: axisColor, size: 8.5, fixed: true });
        addLabel(yAxisX - 6, py + 3, formatDiagramNumber(view.yMin + (view.yMax - view.yMin) * t), { anchor: 'end', color: axisColor, size: 8.5, fixed: true });
      }
    }
    const axisLabelX = showZeroY ? yAxisX : left + width;
    const axisLabelY = showZeroX ? xAxisY : top + height;
    if (view.xLabel) addLabel(axisLabelX, axisLabelY + 25, view.xLabel, { anchor: 'end', color: axisColor, size: 10, fixed: true });
    if (view.yLabel) addLabel(axisLabelX + 7, top + 8, view.yLabel, { anchor: 'start', color: axisColor, size: 10, fixed: true });
  }

  const splitCurve = (expr: string, from: number, to: number, exprX?: string): Array<Array<[number, number]>> => {
    const paths: Array<Array<[number, number]>> = [];
    let current: Array<[number, number]> = [];
    for (let i = 0; i <= 72; i++) {
      const t = from + ((to - from) * i) / 72;
      const scope: Record<string, number> = exprX ? { t } : { x: t };
      const x = exprX ? ev(exprX, scope) : t;
      const y = ev(expr, scope);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        if (current.length > 1) paths.push(current);
        current = [];
        continue;
      }
      current.push([sx(x), sy(y)]);
    }
    if (current.length > 1) paths.push(current);
    return paths;
  };

  for (const el of spec.elements) {
    if (el.id && visible !== null && !visible.has(el.id)) continue;
    const color = paletteColor(el.color, 'accent');
    if (el.kind === 'point') {
      const x = ev(el.x), y = ev(el.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const px = sx(x), py = sy(y);
      parts.push(`<circle cx="${num(px)}" cy="${num(py)}" r="4" fill="${el.hollow ? '#ffffff' : esc(color)}" stroke="${esc(color)}" stroke-width="1.5" />`);
      if (el.label) addLabel(px + 7, py - 6, textOf(el.label), { color });
    } else if (el.kind === 'line') {
      const fx = ev(el.from[0]), fy = ev(el.from[1]), tx = ev(el.to[0]), ty = ev(el.to[1]);
      if (![fx, fy, tx, ty].every(Number.isFinite)) continue;
      const a: [number, number] = [sx(fx), sy(fy)];
      const b: [number, number] = [sx(tx), sy(ty)];
      parts.push(`<line x1="${num(a[0])}" y1="${num(a[1])}" x2="${num(b[0])}" y2="${num(b[1])}" stroke="${esc(color)}" stroke-width="${(el.width ?? 1.5).toFixed(1)}" stroke-linecap="round"${el.dashed ? ' stroke-dasharray="5 4"' : ''} />`);
      if (el.arrow) {
        parts.push(arrowHead(a, b, color));
        if (el.arrow === 'both') parts.push(arrowHead(b, a, color));
      }
      if (el.label) addLabel((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 6, textOf(el.label), { anchor: 'middle', color });
    } else if (el.kind === 'curve') {
      const from = ev(el.from ?? (el.exprX ? 0 : view.xMin));
      const to = ev(el.to ?? (el.exprX ? 1 : view.xMax));
      if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) continue;
      const paths = splitCurve(el.expr, from, to, el.exprX);
      for (const path of paths) {
        parts.push(`<polyline points="${pointsAttr(path)}" fill="none" stroke="${esc(color)}" stroke-width="${(el.width ?? 1.8).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"${el.dashed ? ' stroke-dasharray="5 4"' : ''} />`);
      }
      if (el.label && paths.length) {
        const path = paths[0];
        const mid = path[Math.floor(path.length / 2)];
        addLabel(mid[0], mid[1] - 7, textOf(el.label), { anchor: 'middle', color });
      }
    } else if (el.kind === 'region') {
      const poly: Array<[number, number]> = [];
      let labelAt: [number, number] | null = null;
      if (el.points) {
        for (const [xe, ye] of el.points) {
          const x = ev(xe), y = ev(ye);
          if (Number.isFinite(x) && Number.isFinite(y)) poly.push([sx(x), sy(y)]);
        }
      } else if (el.between) {
        const from = ev(el.between.from), to = ev(el.between.to);
        if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) continue;
        const topPts: Array<[number, number]> = [];
        const bottomPts: Array<[number, number]> = [];
        for (let i = 0; i <= 64; i++) {
          const x = from + ((to - from) * i) / 64;
          const yt = ev(el.between.top, { x });
          const yb = ev(el.between.bottom, { x });
          if (Number.isFinite(yt)) topPts.push([sx(x), sy(yt)]);
          if (Number.isFinite(yb)) bottomPts.push([sx(x), sy(yb)]);
        }
        poly.push(...topPts, ...bottomPts.reverse());
        if (topPts.length && bottomPts.length) {
          const mid = Math.floor(topPts.length / 2);
          labelAt = [topPts[mid][0], (topPts[mid][1] + bottomPts[bottomPts.length - 1 - mid][1]) / 2];
        }
      } else if (el.betweenY) {
        const from = ev(el.betweenY.from), to = ev(el.betweenY.to);
        if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) continue;
        const leftPts: Array<[number, number]> = [];
        const rightPts: Array<[number, number]> = [];
        for (let i = 0; i <= 64; i++) {
          const y = from + ((to - from) * i) / 64;
          const xl = ev(el.betweenY.left, { y });
          const xr = ev(el.betweenY.right, { y });
          if (Number.isFinite(xl)) leftPts.push([sx(xl), sy(y)]);
          if (Number.isFinite(xr)) rightPts.push([sx(xr), sy(y)]);
        }
        poly.push(...leftPts, ...rightPts.reverse());
        if (leftPts.length && rightPts.length) {
          const mid = Math.floor(leftPts.length / 2);
          labelAt = [(leftPts[mid][0] + rightPts[rightPts.length - 1 - mid][0]) / 2, leftPts[mid][1]];
        }
      }
      if (poly.length < 3) continue;
      parts.push(`<polygon points="${pointsAttr(poly)}" fill="${esc(paletteColor(el.fill ?? el.color, 'accent'))}" fill-opacity="${(el.opacity ?? 0.24).toFixed(2)}"${el.color ? ` stroke="${esc(color)}" stroke-width="1"` : ''} />`);
      if (el.label) {
        const c = labelAt ?? [
          poly.reduce((sum, p) => sum + p[0], 0) / poly.length,
          poly.reduce((sum, p) => sum + p[1], 0) / poly.length
        ] as [number, number];
        addLabel(c[0], c[1], textOf(el.label), { anchor: 'middle', color, weight: 600 });
      }
    } else if (el.kind === 'sector') {
      const cx = ev(el.cx), cy = ev(el.cy), r = ev(el.r);
      const innerR = el.innerR === undefined ? 0 : ev(el.innerR);
      const start = ev(el.startAngle), end = ev(el.endAngle);
      if (![cx, cy, r, innerR, start, end].every(Number.isFinite) || r <= 0 || innerR < 0 || start === end) continue;
      const span = end - start;
      const count = Math.min(72, Math.max(8, Math.ceil(Math.abs(span) / 5)));
      const arc = (radius: number, reverse: boolean): Array<[number, number]> => {
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= count; i++) {
          const k = reverse ? count - i : i;
          const angle = ((start + (span * k) / count) * Math.PI) / 180;
          pts.push([sx(cx + radius * Math.cos(angle)), sy(cy + radius * Math.sin(angle))]);
        }
        return pts;
      };
      const poly = [...arc(r, false), ...(innerR > 0 ? arc(innerR, true) : [[sx(cx), sy(cy)] as [number, number]])];
      parts.push(`<polygon points="${pointsAttr(poly)}" fill="${esc(paletteColor(el.fill ?? el.color, 'accent'))}" fill-opacity="${(el.opacity ?? 0.25).toFixed(2)}" stroke="${esc(color)}" stroke-width="1" />`);
      if (el.label) {
        const midAngle = ((start + span / 2) * Math.PI) / 180;
        const midR = innerR > 0 ? (innerR + r) / 2 : r * 0.62;
        addLabel(sx(cx + midR * Math.cos(midAngle)), sy(cy + midR * Math.sin(midAngle)), textOf(el.label), { anchor: 'middle', color });
      }
    } else if (el.kind === 'arc') {
      const cx = ev(el.cx), cy = ev(el.cy), r = ev(el.r);
      const start = ev(el.startAngle), end = ev(el.endAngle);
      if (![cx, cy, r, start, end].every(Number.isFinite) || r <= 0 || start === end) continue;
      const span = end - start;
      const count = Math.min(72, Math.max(8, Math.ceil(Math.abs(span) / 5)));
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= count; i++) {
        const angle = ((start + (span * i) / count) * Math.PI) / 180;
        pts.push([sx(cx + r * Math.cos(angle)), sy(cy + r * Math.sin(angle))]);
      }
      parts.push(`<polyline points="${pointsAttr(pts)}" fill="none" stroke="${esc(color)}" stroke-width="${(el.width ?? 1.8).toFixed(1)}" stroke-linecap="round"${el.dashed ? ' stroke-dasharray="5 4"' : ''} />`);
      if (el.label) {
        const mid = pts[Math.floor(pts.length / 2)];
        addLabel(mid[0], mid[1] - 7, textOf(el.label), { anchor: 'middle', color });
      }
    } else if (el.kind === 'label') {
      const x = ev(el.x), y = ev(el.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const anchor = el.align === 'left' ? 'start' : el.align === 'right' ? 'end' : el.align === 'center' ? 'middle' : 'start';
      addLabel(sx(x), sy(y), textOf(el.text), { anchor, color });
    } else if (el.kind === 'seq') {
      const n = el.items.length;
      const x0 = el.x === undefined ? 0 : ev(el.x);
      const y0 = el.y === undefined ? (view.yMin + view.yMax) / 2 : ev(el.y);
      const cw = el.cellWidth === undefined ? 1 : ev(el.cellWidth);
      const ch = el.cellHeight === undefined ? 0.8 : ev(el.cellHeight);
      const loRaw = el.lo === undefined ? 0 : ev(el.lo);
      const hiRaw = el.hi === undefined ? n - 1 : ev(el.hi);
      const midRaw = el.mid === undefined ? NaN : ev(el.mid);
      const lo = Number.isFinite(loRaw) ? Math.max(0, Math.min(n - 1, Math.floor(loRaw))) : 0;
      const hi = Number.isFinite(hiRaw) ? Math.max(0, Math.min(n - 1, Math.floor(hiRaw))) : n - 1;
      const mid = Number.isFinite(midRaw) ? Math.round(midRaw) : NaN;
      if (![x0, y0, cw, ch].every(Number.isFinite) || cw <= 0 || ch <= 0) continue;
      for (let i = 0; i < n; i++) {
        const xa = sx(x0 + i * cw), xb = sx(x0 + (i + 1) * cw);
        const ya = sy(y0 - ch / 2), yb = sy(y0 + ch / 2);
        const rx = Math.min(xa, xb) + 1.5, ry = Math.min(ya, yb) + 1.5;
        const rw = Math.max(1, Math.abs(xb - xa) - 3), rh = Math.max(1, Math.abs(yb - ya) - 3);
        const active = lo <= hi && i >= lo && i <= hi;
        parts.push(`<rect x="${num(rx)}" y="${num(ry)}" width="${num(rw)}" height="${num(rh)}" rx="3" fill="${active ? '#edf5f1' : '#ffffff'}" stroke="${i === mid ? '#2f7d65' : active ? '#667085' : '#d9ddd7'}" stroke-width="${i === mid ? '2.2' : '1'}" opacity="${active ? '1' : '0.45'}" />`);
        addLabel((xa + xb) / 2, (ya + yb) / 2 + 4, formatDiagramNumber(ev(el.items[i])), { anchor: 'middle', color: active ? '#1d2420' : '#667085', size: 11, weight: i === mid ? 700 : 500, fixed: true });
      }
      if (el.label) addLabel(sx(x0), sy(y0 + ch / 2) - 5, textOf(el.label), { color });
    } else if (el.kind === 'vector') {
      const fx = ev(el.from[0]), fy = ev(el.from[1]), tx = ev(el.to[0]), ty = ev(el.to[1]);
      if (![fx, fy, tx, ty].every(Number.isFinite)) continue;
      const a: [number, number] = [sx(fx), sy(fy)];
      const b: [number, number] = [sx(tx), sy(ty)];
      if (el.showComponents) {
        const corner: [number, number] = [b[0], a[1]];
        parts.push(`<line x1="${num(a[0])}" y1="${num(a[1])}" x2="${num(corner[0])}" y2="${num(corner[1])}" stroke="#667085" stroke-width="1" stroke-dasharray="4 3" opacity="0.7" />`);
        parts.push(`<line x1="${num(corner[0])}" y1="${num(corner[1])}" x2="${num(b[0])}" y2="${num(b[1])}" stroke="#667085" stroke-width="1" stroke-dasharray="4 3" opacity="0.7" />`);
      }
      parts.push(`<line x1="${num(a[0])}" y1="${num(a[1])}" x2="${num(b[0])}" y2="${num(b[1])}" stroke="${esc(color)}" stroke-width="${(el.width ?? 2).toFixed(1)}" stroke-linecap="round"${el.dashed ? ' stroke-dasharray="5 4"' : ''} />`);
      parts.push(arrowHead(a, b, color));
      if (el.label) addLabel((a[0] + b[0]) / 2 + 6, (a[1] + b[1]) / 2 - 6, textOf(el.label), { color, weight: 600 });
    } else if (el.kind === 'vectorField') {
      const samples = sampleDiagramVectorField(el, (expr, extra) => ev(expr, extra), {
        xMin: view.xMin, xMax: view.xMax, yMin: view.yMin, yMax: view.yMax
      });
      if (samples.length === 0) continue;
      const cols = Math.max(3, Math.min(12, Math.round(el.cols ?? 7)));
      const rows = Math.max(3, Math.min(12, Math.round(el.rows ?? 7)));
      const maxArrow = Math.min(width / cols, height / rows) * 0.46;
      const maxMagnitude = Math.max(1e-9, ...samples.map((sample) => sample.magnitude));
      samples.forEach((sample) => {
        if (sample.magnitude < 1e-9) return;
        const px = sx(sample.x);
        const py = sy(sample.y);
        if (!Number.isFinite(px) || !Number.isFinite(py)) return;
        const factor = el.normalize ? 1 : sample.magnitude / maxMagnitude;
        const len = Math.max(2.5, Math.min(maxArrow * 1.6, maxArrow * factor * (el.scale ?? 1)));
        if (len < 1.2) return;
        const tip: [number, number] = [px + (sample.dx / sample.magnitude) * len, py - (sample.dy / sample.magnitude) * len];
        parts.push(`<line x1="${num(px)}" y1="${num(py)}" x2="${num(tip[0])}" y2="${num(tip[1])}" stroke="${esc(color)}" stroke-width="1.2" stroke-linecap="round" opacity="${(el.opacity ?? 0.85).toFixed(2)}" />`);
        parts.push(arrowHead([px, py], tip, color, 4.5));
      });
      if (el.label) addLabel(left + 4, top - 8, textOf(el.label), { anchor: 'start', color, weight: 600 });
    } else if (el.kind === 'bar') {
      const x = ev(el.x), y = ev(el.y), w = ev(el.width), h = ev(el.height);
      if (![x, y, w, h].every(Number.isFinite) || w === 0) continue;
      const p1 = [sx(x), sy(y)] as [number, number];
      const p2 = [sx(x + w), sy(y + h)] as [number, number];
      const rx = Math.min(p1[0], p2[0]), ry = Math.min(p1[1], p2[1]);
      const rw = Math.max(1, Math.abs(p2[0] - p1[0])), rh = Math.max(1, Math.abs(p2[1] - p1[1]));
      parts.push(`<rect x="${num(rx)}" y="${num(ry)}" width="${num(rw)}" height="${num(rh)}" fill="${esc(color)}" fill-opacity="${(el.opacity ?? 0.72).toFixed(2)}" stroke="${esc(color)}" stroke-width="1" />`);
      if (el.label) addLabel(rx + rw / 2, ry - 4, textOf(el.label), { anchor: 'middle', color, weight: 600 });
    } else if (el.kind === 'matrix') {
      const rows = el.rows;
      const cols = Math.max(...rows.map((row) => row.length));
      const cw = el.cellWidth === undefined ? 0.72 : ev(el.cellWidth);
      const ch = el.cellHeight === undefined ? 0.58 : ev(el.cellHeight);
      const x0 = el.x === undefined ? (view.xMin + view.xMax) / 2 - (cols * cw) / 2 : ev(el.x);
      const y0 = el.y === undefined ? (view.yMin + view.yMax) / 2 + (rows.length * ch) / 2 : ev(el.y);
      if (![cw, ch, x0, y0].every(Number.isFinite) || cw <= 0 || ch <= 0) continue;
      rows.forEach((row, r) => row.forEach((cell, c) => {
        const xa = sx(x0 + c * cw), xb = sx(x0 + (c + 1) * cw);
        const ya = sy(y0 - r * ch), yb = sy(y0 - (r + 1) * ch);
        const rx = Math.min(xa, xb), ry = Math.min(ya, yb), rw = Math.abs(xb - xa), rh = Math.abs(yb - ya);
        parts.push(`<rect x="${num(rx + 0.8)}" y="${num(ry + 0.8)}" width="${num(Math.max(1, rw - 1.6))}" height="${num(Math.max(1, rh - 1.6))}" fill="#ffffff" stroke="${esc(color)}" stroke-width="1" />`);
        addLabel(rx + rw / 2, ry + rh / 2 + 4, typeof cell === 'number' ? formatDiagramNumber(cell) : textOf(cell), { anchor: 'middle', color: '#1d2420', size: 10.5, fixed: true });
      }));
      if (el.label) addLabel(sx(x0), sy(y0) - 5, textOf(el.label), { color });
    } else if (el.kind === 'trace') {
      const at = ev(el.at);
      if (!Number.isFinite(at)) continue;
      const y = ev(el.expr, { x: at });
      if (!Number.isFinite(y)) continue;
      const px = sx(at), py = sy(y);
      const span = (el.to !== undefined ? ev(el.to) : view.xMax) - (el.from !== undefined ? ev(el.from) : view.xMin);
      if (el.tangent && Number.isFinite(span)) {
        const h = Math.max(1e-5, Math.abs(span) / 5000);
        const slope = (ev(el.expr, { x: at + h }) - y) / h;
        if (Number.isFinite(slope)) {
          const dx = Math.abs(span) * 0.18;
          const a: [number, number] = [sx(at - dx), sy(y - slope * dx)];
          const b: [number, number] = [sx(at + dx), sy(y + slope * dx)];
          parts.push(`<line x1="${num(a[0])}" y1="${num(a[1])}" x2="${num(b[0])}" y2="${num(b[1])}" stroke="#b7791f" stroke-width="1.4" stroke-dasharray="5 4" />`);
          addLabel(b[0] + 3, b[1] - 4, `斜率 ${formatDiagramNumber(slope)}`, { color: '#b7791f', size: 9.5 });
        }
      }
      parts.push(`<circle cx="${num(px)}" cy="${num(py)}" r="5" fill="${esc(color)}" stroke="#ffffff" stroke-width="1.6" />`);
      if (el.label) addLabel(px + 8, py - 7, textOf(el.label), { color, weight: 600 });
    } else if (el.kind === 'node') {
      const pos = nodePositions.get(el.id);
      if (!pos) continue;
      const px = sx(pos.x), py = sy(pos.y);
      const stateColor = pos.state === 'mastered' ? '#2c7a5b' : pos.state === 'learning' ? '#b7791f' : pos.state === 'weak' ? '#b42318' : undefined;
      const stateFill = pos.state === 'mastered' ? '#edf7f1' : pos.state === 'learning' ? '#fff8e6' : pos.state === 'weak' ? '#fbecea' : '#ffffff';
      const nodeColor = stateColor ?? paletteColor(pos.color as DiagramColor, 'accent');
      if (pos.shape === 'circle') {
        parts.push(`<circle cx="${num(px)}" cy="${num(py)}" r="16" fill="${stateFill}" stroke="${esc(nodeColor)}" stroke-width="1.8" />`);
      } else {
        const labelLen = Array.from(pos.label).length;
        const w = Math.max(34, Math.min(160, labelLen * 11 + 14));
        parts.push(`<rect x="${num(px - w / 2)}" y="${num(py - 14)}" width="${num(w)}" height="28" rx="4" fill="${stateFill}" stroke="${esc(nodeColor)}" stroke-width="1.8" />`);
      }
      addLabel(px, py + 4, pos.label, { anchor: 'middle', color: '#1d2420', size: 10.5, weight: 600, fixed: true });
    } else if (el.kind === 'edge') {
      const a = nodePositions.get(el.from);
      const b = nodePositions.get(el.to);
      if (!a || !b) continue;
      const ax = sx(a.x), ay = sy(a.y), bx = sx(b.x), by = sy(b.y);
      const clipped = clipDiagramEdgeEndpoints(ax, ay, a.label, a.shape, bx, by, b.label, b.shape);
      parts.push(`<line x1="${num(clipped.start[0])}" y1="${num(clipped.start[1])}" x2="${num(clipped.end[0])}" y2="${num(clipped.end[1])}" stroke="${esc(color)}" stroke-width="1.5"${el.dashed ? ' stroke-dasharray="5 4"' : ''} />`);
      if (el.directed) parts.push(arrowHead(clipped.start, clipped.end, color, 6));
      if (el.label) addLabel((clipped.start[0] + clipped.end[0]) / 2, (clipped.start[1] + clipped.end[1]) / 2 - 6, textOf(el.label), { anchor: 'middle', color });
    }
  }

  // Keep labels readable: truncate to a small budget, hide extra core labels and avoid collisions.
  const MOVABLE = labels.filter((label) => !label.fixed);
  const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = labels.filter((label) => label.fixed).map((label) => {
    const w = Math.max(label.size, Array.from(label.text).reduce((sum, ch) => sum + (/[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? label.size : label.size * 0.58), 0)) + 4;
    const x1 = label.anchor === 'middle' ? label.x - w / 2 : label.anchor === 'end' ? label.x - w + 2 : label.x - 2;
    return { x1, y1: label.y - label.size - 3, x2: x1 + w, y2: label.y + 1 };
  });
  const offsets: Array<[number, number]> = [
    [0, 0], [0, -14], [0, 14], [14, 0], [-14, 0],
    [16, -12], [-16, -12], [16, 12], [-16, 12],
    [0, -30], [0, 30], [28, -22], [-28, -22], [28, 22], [-28, 22]
  ];
  for (const label of MOVABLE) {
    const w = Math.max(label.size, Array.from(label.text).reduce((sum, ch) => sum + (/[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? label.size : label.size * 0.58), 0)) + 4;
    const h = label.size + 4;
    let chosen: [number, number] = [0, 0];
    for (const [dx, dy] of offsets) {
      const x = label.x + dx;
      const y = label.y + dy;
      const x1 = label.anchor === 'middle' ? x - w / 2 : label.anchor === 'end' ? x - w + 2 : x - 2;
      const box = { x1, y1: y - h + 1, x2: x1 + w, y2: y + 1 };
      if (box.x1 < 2 || box.y1 < 2 || box.x2 > W - 2 || box.y2 > H - 2) continue;
      if (!placed.some((item) => compareLabelBoxes(box, item))) {
        chosen = [dx, dy];
        placed.push(box);
        break;
      }
    }
    label.x += chosen[0];
    label.y += chosen[1];
  }
  for (const label of labels) {
    parts.push(`<text x="${num(label.x)}" y="${num(label.y)}" text-anchor="${label.anchor}" fill="${esc(label.color ?? '#1d2420')}" stroke="#ffffff" stroke-width="3" stroke-linejoin="round" stroke-opacity="0.9" paint-order="stroke" font-size="${label.size}" font-weight="${label.weight}">${esc(label.text)}</text>`);
  }
  parts.push('</svg>');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.title ?? '教学图')}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif">${parts.join('')}</svg>`;
}

export interface StaticFigurePanel {
  svg: string;
  label?: string;
}

export interface StaticFigureData {
  kind: StaticFigureKind;
  title?: string;
  caption?: string;
  panels: StaticFigurePanel[];
}

function figureCaption(title: string | undefined, caption: string | undefined): string {
  const bits: string[] = [];
  if (title?.trim()) bits.push(`<strong>${esc(title.trim())}</strong>`);
  if (caption?.trim()) bits.push(esc(caption.trim()));
  return bits.length ? `<figcaption>${bits.join(' · ')}</figcaption>` : '';
}

function panelsHtml(data: StaticFigureData): string {
  const panels = data.panels.map((panel) => {
    const label = panel.label ? `<div class="lo-figure-step">${esc(panel.label)}</div>` : '';
    return `<div class="lo-figure-panel">${panel.svg}${label}</div>`;
  });
  const gridClass = panels.length > 1
    ? `lo-figure-grid is-multi${data.kind === 'scene3d' ? ' is-scene3d' : ''}`
    : 'lo-figure-grid';
  return `<figure class="lo-figure lo-figure-${data.kind === 'scene3d' ? 'scene3d' : 'diagram'}"><div class="${gridClass}">${panels.join('')}</div>${figureCaption(data.title, data.caption)}</figure>`;
}

export function diagramStaticFigureData(spec: DiagramSpec, options: { width?: number; height?: number } = {}): StaticFigureData {
  const width = options.width ?? 440;
  const height = options.height ?? 300;
  const stepTotal = spec.steps.length;
  let panelSteps: number[] = [0];
  if (stepTotal > 1) {
    if (stepTotal === 2) panelSteps = [0, 1];
    else panelSteps = [0, Math.floor((stepTotal - 1) / 2), stepTotal - 1];
  }
  const panels = panelSteps.map((stepIndex) => {
    const svg = renderDiagramSvgString(spec, { width, height, stepIndex, hideLabels: false });
    const step = spec.steps[stepIndex];
    const label = step ? `第 ${stepIndex + 1} 步：${cleanDiagramLabel(step.label, 42)}` : undefined;
    return { svg, label };
  });
  return { kind: 'diagram', title: spec.title, caption: spec.caption, panels };
}

/** Renders a 2D diagram as one panel per key step (at most 3) for static handouts/PDF. */
export function renderDiagramStaticFigure(spec: DiagramSpec, options: { width?: number; height?: number } = {}): string {
  return panelsHtml(diagramStaticFigureData(spec, options));
}

export function scene3DStaticFigureData(spec: Scene3DSpec, options: { width?: number; height?: number } = {}): StaticFigureData {
  const width = options.width ?? 420;
  const height = options.height ?? 310;
  const finalStep = Math.max(0, spec.steps.length - 1);
  const params = scene3DParamsForStep(spec, finalStep);
  const visibleIds = scene3DVisibleIdsForStep(spec, finalStep);
  const baseCamera = scene3DCameraForStep(spec, finalStep);
  const views = spec.views?.length
    ? spec.views.slice(0, 3)
    : [
        { label: '默认视角', yaw: baseCamera.yaw, pitch: baseCamera.pitch, zoom: baseCamera.zoom },
        { label: '俯视投影', yaw: 0, pitch: 82, zoom: baseCamera.zoom },
        { label: '正面', yaw: 0, pitch: 0, zoom: baseCamera.zoom }
      ];
  const panels = views.map((view) => {
    const camera = { yaw: view.yaw, pitch: view.pitch, zoom: view.zoom ?? 1 };
    const svg = renderScene3DSvgString(spec, {
      width,
      height,
      params,
      visibleIds,
      camera,
      showAllLabels: false,
      showLabels: true,
      background: '#ffffff'
    });
    return { svg, label: view.label ?? '视角' };
  });
  return { kind: 'scene3d', title: spec.title, caption: spec.caption, panels };
}

/** Renders a 3D scene as a static multi-view figure (default view, top projection, front) for PDF. */
export function renderScene3DStaticFigure(spec: Scene3DSpec, options: { width?: number; height?: number } = {}): string {
  return panelsHtml(scene3DStaticFigureData(spec, options));
}

export type StaticFigureKind = 'diagram' | 'scene3d';
export type StaticFigureRender = { ok: true; html: string } | { ok: false; error: string };
export type StaticFigurePanelsResult = { ok: true; data: StaticFigureData } | { ok: false; error: string };

/** Decodes a `data-lo-diagram` / `data-lo-scene3d` HTML attribute value into panel data. */
export function renderStaticFigurePanels(kind: StaticFigureKind, raw: string): StaticFigurePanelsResult {
  const text = raw.trim();
  if (!text) return { ok: false, error: '图形数据为空' };
  if (kind === 'diagram') {
    const parsed = parseDiagramSpec(text);
    if (!parsed.ok) return parsed;
    return { ok: true, data: diagramStaticFigureData(parsed.spec) };
  }
  const parsed = parseScene3DSpec(text);
  if (!parsed.ok) return parsed;
  return { ok: true, data: scene3DStaticFigureData(parsed.spec) };
}

/** Decodes a `data-lo-diagram` / `data-lo-scene3d` HTML attribute value into a static figure. */
export function renderStaticFigureDataAttr(kind: StaticFigureKind, raw: string): StaticFigureRender {
  const result = renderStaticFigurePanels(kind, raw);
  if (!result.ok) return result;
  return { ok: true, html: panelsHtml(result.data) };
}

/** Helper for print-html: returns fallback note HTML when raw JSON is invalid. */
export function renderStatementFigure(kind: StaticFigureKind, raw: string): string {
  const result = renderStaticFigureDataAttr(kind, raw);
  if (result.ok) return result.html;
  return `<div class="lo-figure-error" role="note">图形数据无效：${esc(result.error)}</div>`;
}
