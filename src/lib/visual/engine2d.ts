/**
 * Unified 2D diagram render engine (Single Scene IR).
 * Shared by interactive `DiagramBlock.svelte` and static `diagram-static.ts` (PDF / handouts / SVG export),
 * eliminating duplicated geometry, sampling, layout and label-collision code.
 */

import {
  cleanDiagramLabel,
  clipDiagramEdgeEndpoints,
  compileDiagramExpression,
  formatDiagramNumber,
  interpolateDiagramText,
  layoutDiagramGraph,
  sampleDiagramVectorField,
  type DiagramColor,
  type DiagramElement,
  type DiagramSpec
} from '../diagram';

export interface DiagramThemePalette {
  colors: Record<DiagramColor, string>;
  surface: string;
  ink: string;
  inkMuted: string;
  rule: string;
  halo: string;
  seqActiveFill: string;
  stateColors: {
    mastered: { stroke: string; fill: string };
    learning: { stroke: string; fill: string };
    weak: { stroke: string; fill: string };
  };
}

export const STATIC_DIAGRAM_THEME: DiagramThemePalette = {
  colors: {
    accent: '#2f7d65',
    blue: '#2f6fb0',
    green: '#2c7a5b',
    red: '#b42318',
    orange: '#b7791f',
    purple: '#6b4fa0',
    gray: '#667085'
  },
  surface: '#ffffff',
  ink: '#1d2420',
  inkMuted: '#667085',
  rule: '#d9ddd7',
  halo: '#ffffff',
  seqActiveFill: '#edf5f1',
  stateColors: {
    mastered: { stroke: '#2c7a5b', fill: '#edf7f1' },
    learning: { stroke: '#b7791f', fill: '#fff8e6' },
    weak: { stroke: '#b42318', fill: '#fbecea' }
  }
};

export const INTERACTIVE_DIAGRAM_THEME: DiagramThemePalette = {
  colors: {
    accent: 'var(--accent, #2f7d65)',
    blue: 'var(--blue-600, #2f6fb0)',
    green: 'var(--green-700, #2c7a5b)',
    red: 'var(--danger, #b42318)',
    orange: 'var(--brass, #b7791f)',
    purple: '#6b4fa0',
    gray: 'var(--ink-3, #667085)'
  },
  surface: 'var(--surface, #ffffff)',
  ink: 'var(--ink, #1d2420)',
  inkMuted: 'var(--ink-3, #667085)',
  rule: 'var(--rule, #d9ddd7)',
  halo: 'var(--surface, #ffffff)',
  seqActiveFill: 'var(--green-wash, #edf5f1)',
  stateColors: {
    mastered: { stroke: 'var(--green-700, #2c7a5b)', fill: 'color-mix(in srgb, var(--success, #2c7a5b) 12%, var(--surface, #ffffff))' },
    learning: { stroke: 'var(--brass, #b7791f)', fill: 'color-mix(in srgb, var(--brass, #b7791f) 14%, var(--surface, #ffffff))' },
    weak: { stroke: 'var(--danger, #b42318)', fill: 'color-mix(in srgb, var(--danger, #b42318) 12%, var(--surface, #ffffff))' }
  }
};

export interface RenderShape {
  key: string;
  kind: 'polygon' | 'polyline' | 'path' | 'circle' | 'rect' | 'line';
  points?: string;
  d?: string;
  cx?: number;
  cy?: number;
  r?: number;
  x?: number;
  y?: number;
  rx?: number;
  width?: number;
  height?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  stroke?: string;
  fill?: string;
  strokeWidth?: number;
  opacity?: number;
  dashed?: boolean;
}

export interface RenderLabel {
  key: string;
  x: number;
  y: number;
  text: string;
  anchor: 'start' | 'middle' | 'end';
  color?: string;
  size: number;
  weight: number;
  masked?: boolean;
  fixed?: boolean;
  priority: 'essential' | 'core' | 'aux';
  fullText?: string;
}

export interface DiagramRenderScene {
  width: number;
  height: number;
  background: string;
  halo: string;
  shapes: RenderShape[];
  labels: RenderLabel[];
  totalCoreLabels: number;
  hiddenLabelCount: number;
}

export interface BuildDiagramSceneOptions {
  width?: number;
  height?: number;
  params?: Record<string, number>;
  visibleIds?: Set<string> | null;
  labelsHidden?: boolean;
  revealedLabels?: ReadonlySet<string>;
  showTicks?: boolean;
  showAllLabels?: boolean;
  theme?: DiagramThemePalette;
  paletteOverride?: Partial<Record<DiagramColor, string>>;
  curveKind?: 'path' | 'polyline';
}

function finitePoint(x: number, y: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y);
}

function fmt(value: number): string {
  return (Math.round(value * 10) / 10).toFixed(1);
}

function pointsText(points: Array<[number, number]>): string {
  return points.map(([x, y]) => `${fmt(x)},${fmt(y)}`).join(' ');
}

function estimateTextWidth(value: string, size: number): number {
  let width = 0;
  for (const char of value) {
    width += /[\u2e80-\u9fff\uff00-\uffef]/.test(char) ? size : size * 0.58;
  }
  return Math.max(size, width);
}

interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function labelBox(label: RenderLabel, dx = 0, dy = 0): LabelBox {
  const size = label.size;
  const width = estimateTextWidth(label.text, size) + 4;
  const height = size + 4;
  const x = label.x + dx;
  const baseY = label.y + dy;
  const x1 = label.anchor === 'start' ? x - 2 : label.anchor === 'middle' ? x - width / 2 : x - width + 2;
  return { x1, y1: baseY - height + 1, x2: x1 + width, y2: baseY + 1 };
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return a.x1 < b.x2 + 2 && a.x2 + 2 > b.x1 && a.y1 < b.y2 + 2 && a.y2 + 2 > b.y1;
}

function avoidLabelOverlap(labels: RenderLabel[], W: number, H: number): RenderLabel[] {
  const offsets: Array<[number, number]> = [
    [0, 0], [0, -14], [0, 14], [14, 0], [-14, 0],
    [16, -12], [-16, -12], [16, 12], [-16, 12],
    [0, -28], [0, 28], [28, 0], [-28, 0],
    [28, -22], [-28, -22], [28, 22], [-28, 22]
  ];
  const occupied: LabelBox[] = [];
  const movable: RenderLabel[] = [];
  for (const label of labels) {
    if (label.fixed) occupied.push(labelBox(label));
    else movable.push(label);
  }
  const placed = new Map<string, { x: number; y: number }>();
  for (const label of movable) {
    let best: { dx: number; dy: number; overlap: number } | null = null;
    for (const [dx, dy] of offsets) {
      const box = labelBox(label, dx, dy);
      const outside = box.x1 < 2 || box.y1 < 2 || box.x2 > W - 2 || box.y2 > H - 2;
      if (outside) continue;
      const overlap = occupied.reduce((sum, item) => sum + (boxesOverlap(box, item) ? 1 : 0), 0);
      if (overlap === 0) {
        best = { dx, dy, overlap: 0 };
        break;
      }
      if (!best || overlap < best.overlap) best = { dx, dy, overlap };
    }
    const dx = best?.dx ?? 0;
    const dy = best?.dy ?? 0;
    placed.set(label.key, { x: label.x + dx, y: label.y + dy });
    occupied.push(labelBox(label, dx, dy));
  }
  return labels.map((label) => {
    const moved = placed.get(label.key);
    return moved ? { ...label, x: moved.x, y: moved.y } : label;
  });
}

function addArrowHead(
  shapes: RenderShape[],
  key: string,
  from: [number, number],
  to: [number, number],
  color: string,
  size = 7
) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const len = Math.hypot(dx, dy);
  if (!Number.isFinite(len) || len < 1e-6) return;
  const ux = dx / len;
  const uy = dy / len;
  const left: [number, number] = [to[0] - ux * size - uy * size * 0.45, to[1] - uy * size + ux * size * 0.45];
  const right: [number, number] = [to[0] - ux * size + uy * size * 0.45, to[1] - uy * size - ux * size * 0.45];
  shapes.push({
    key: `${key}-head`,
    kind: 'polygon',
    points: pointsText([to, left, right]),
    fill: color,
    stroke: color,
    strokeWidth: 0.8
  });
}

export function buildDiagramScene(spec: DiagramSpec, options: BuildDiagramSceneOptions = {}): DiagramRenderScene {
  const W = options.width ?? 420;
  const H = options.height ?? 300;
  const baseTheme = options.theme ?? STATIC_DIAGRAM_THEME;
  const palette: Record<DiagramColor, string> = options.paletteOverride
    ? { ...baseTheme.colors, ...options.paletteOverride }
    : baseTheme.colors;

  const params: Record<string, number> = {
    ...Object.fromEntries(spec.params.map((param) => [param.id, param.value])),
    ...(options.params ?? {})
  };
  const visibleIds = options.visibleIds ?? null;
  const labelsHidden = Boolean(options.labelsHidden);
  const revealedLabels = options.revealedLabels;
  const showTicks = options.showTicks ?? (spec.density === 'detailed');
  const showAllLabels = options.showAllLabels ?? (spec.density === 'detailed');

  const isGraph = spec.type === 'graph';
  const showAxes = !isGraph && spec.view.axes !== false;
  const pad = isGraph || !showAxes ? { l: 24, r: 24, t: 22, b: 22 } : { l: 44, r: 18, t: 22, b: 34 };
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

  const expressionCache = new Map<string, (scope: Record<string, number>) => number>();
  const ev = (expr: number | string | undefined, extra: Record<string, number> = {}): number => {
    if (expr === undefined) return NaN;
    if (typeof expr === 'number') return Number.isFinite(expr) ? expr : NaN;
    const scope = { ...params, ...extra };
    const key = Object.keys(scope).sort().join(',') + '|' + expr;
    let fn = expressionCache.get(key);
    if (!fn) {
      try {
        fn = compileDiagramExpression(expr, Object.keys(scope));
        expressionCache.set(key, fn);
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
  const colorOf = (color: DiagramColor | undefined, fallback: DiagramColor = 'accent') => palette[color ?? fallback];

  const shapes: RenderShape[] = [];
  const labels: RenderLabel[] = [];
  const visible = (el: DiagramElement) => !el.id || visibleIds === null || visibleIds.has(el.id);

  const addLabel = (
    key: string,
    x: number,
    y: number,
    value: string,
    opts: {
      anchor?: 'start' | 'middle' | 'end';
      color?: string;
      size?: number;
      weight?: number;
      maskable?: boolean;
      fixed?: boolean;
      priority?: 'essential' | 'core' | 'aux';
      maxChars?: number;
    } = {}
  ) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const masked = labelsHidden && (opts.maskable ?? true) && !(revealedLabels?.has(key));
    const display = cleanDiagramLabel(value, opts.maxChars ?? 18);
    labels.push({
      key,
      x,
      y,
      text: masked ? '？' : display,
      fullText: !masked && display !== value ? value : undefined,
      anchor: opts.anchor ?? 'start',
      color: opts.color,
      size: opts.size ?? 11,
      weight: opts.weight ?? 500,
      masked,
      fixed: opts.fixed,
      priority: opts.priority ?? 'core'
    });
  };

  // 1. Axes & grid for plot diagrams (omitted when view.axes === false for schematic figures)
  if (!isGraph) {
    if (view.grid) {
      for (let i = 1; i <= 3; i++) {
        const t = i / 4;
        const gx = left + width * t;
        const gy = top + height * t;
        shapes.push({ key: `grid-v-${i}`, kind: 'line', x1: gx, y1: top, x2: gx, y2: top + height, stroke: baseTheme.rule, strokeWidth: 0.7, opacity: 0.55 });
        shapes.push({ key: `grid-h-${i}`, kind: 'line', x1: left, y1: gy, x2: left + width, y2: gy, stroke: baseTheme.rule, strokeWidth: 0.7, opacity: 0.55 });
      }
    }
    if (showAxes) {
      const showZeroX = view.yMin <= 0 && view.yMax >= 0;
      const showZeroY = view.xMin <= 0 && view.xMax >= 0;
      const axisColor = baseTheme.inkMuted;
      const yAxisX = showZeroY ? sx(0) : left;
      const xAxisY = showZeroX ? sy(0) : top + height;
      shapes.push({ key: 'axis-y', kind: 'line', x1: yAxisX, y1: top, x2: yAxisX, y2: top + height, stroke: axisColor, strokeWidth: 1 });
      shapes.push({ key: 'axis-x', kind: 'line', x1: left, y1: xAxisY, x2: left + width, y2: xAxisY, stroke: axisColor, strokeWidth: 1 });
      addArrowHead(shapes, 'axis-y-tip', [yAxisX, top + 10], [yAxisX, top], axisColor, 5);
      addArrowHead(shapes, 'axis-x-tip', [left + width - 10, xAxisY], [left + width, xAxisY], axisColor, 5);

      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        const xVal = view.xMin + (view.xMax - view.xMin) * t;
        const yVal = view.yMin + (view.yMax - view.yMin) * t;
        const px = left + width * t;
        const py = top + height * (1 - t);
        shapes.push({ key: `tick-x-${i}`, kind: 'line', x1: px, y1: xAxisY - 3, x2: px, y2: xAxisY + 3, stroke: axisColor, strokeWidth: 1 });
        shapes.push({ key: `tick-y-${i}`, kind: 'line', x1: yAxisX - 3, y1: py, x2: yAxisX + 3, y2: py, stroke: axisColor, strokeWidth: 1 });
        if (showTicks) {
          addLabel(`tick-label-x-${i}`, px, xAxisY + 13, formatDiagramNumber(xVal), { anchor: 'middle', color: axisColor, size: 8.5, maskable: false, fixed: true, priority: 'aux', maxChars: 8 });
          addLabel(`tick-label-y-${i}`, yAxisX - 6, py + 3, formatDiagramNumber(yVal), { anchor: 'end', color: axisColor, size: 8.5, maskable: false, fixed: true, priority: 'aux', maxChars: 8 });
        }
      }
      if (view.xLabel) addLabel('view-x-label', left + width - 2, xAxisY + 25, view.xLabel, { anchor: 'end', color: axisColor, size: 10, maskable: false, fixed: true, priority: 'essential', maxChars: 12 });
      if (view.yLabel) addLabel('view-y-label', yAxisX + 7, top + 8, view.yLabel, { anchor: 'start', color: axisColor, size: 10, maskable: false, fixed: true, priority: 'essential', maxChars: 12 });
    }
  }

  // 2. Precompute graph node positions and detect bidirectional edge pairs
  const nodePositions = new Map<string, { x: number; y: number; shape: 'circle' | 'box'; color: DiagramColor; label: string; state?: 'mastered' | 'learning' | 'weak' }>();
  const edgePairCounts = new Map<string, number>();
  if (isGraph) {
    const nodes = spec.elements.filter((el): el is Extract<DiagramElement, { kind: 'node' }> => el.kind === 'node');
    const edges = spec.elements.filter((el): el is Extract<DiagramElement, { kind: 'edge' }> => el.kind === 'edge');
    const auto = layoutDiagramGraph(nodes, edges);
    nodes.forEach((node, index) => {
      const fallback = auto.get(node.id) ?? {
        x: (index % Math.max(1, Math.ceil(Math.sqrt(nodes.length)))) * 30 + 20,
        y: 80 - Math.floor(index / Math.max(1, Math.ceil(Math.sqrt(nodes.length)))) * 30
      };
      nodePositions.set(node.id, {
        x: node.x === undefined ? fallback.x : ev(node.x),
        y: node.y === undefined ? fallback.y : ev(node.y),
        shape: node.shape ?? 'box',
        color: node.color ?? 'accent',
        label: textOf(node.label),
        state: node.state
      });
    });
    for (const edge of edges) {
      const pair = [edge.from, edge.to].sort().join('\u0000');
      edgePairCounts.set(pair, (edgePairCounts.get(pair) ?? 0) + 1);
    }
  }

  // Curve sampling with discontinuity clipping (prevents 1/x or tan(x) asymptote lines slashing the canvas)
  const sampleCurveSegments = (expr: string, from: number, to: number, exprX?: string): { segments: string[]; validPoints: Array<[number, number]> } => {
    const count = 96;
    const maxJumpPx = Math.max(H, W) * 1.45;
    const segments: string[] = [];
    const validPoints: Array<[number, number]> = [];
    let current: Array<[number, number]> = [];
    let prevPx: [number, number] | null = null;
    const flush = () => {
      if (current.length > 1) segments.push(pointsText(current));
      current = [];
      prevPx = null;
    };
    for (let i = 0; i <= count; i++) {
      const t = from + ((to - from) * i) / count;
      const scope: Record<string, number> = exprX ? { t } : { x: t };
      const x = exprX ? ev(exprX, scope) : t;
      const y = ev(expr, scope);
      if (!finitePoint(x, y)) { flush(); continue; }
      const px = sx(x);
      const py = sy(y);
      if (!finitePoint(px, py) || Math.abs(px) > W * 5 || Math.abs(py) > H * 5) { flush(); continue; }
      if (prevPx && Math.hypot(px - prevPx[0], py - prevPx[1]) > maxJumpPx) flush();
      validPoints.push([px, py]);
      current.push([px, py]);
      prevPx = [px, py];
    }
    flush();
    return { segments, validPoints };
  };

  // 3. Elements
  const elements = spec.elements;
  for (let index = 0; index < elements.length; index++) {
    const el = elements[index];
    if (!visible(el)) continue;
    const key = el.id ?? `el-${index}`;
    const color = colorOf(el.color, 'accent');

    if (el.kind === 'point') {
      const x = ev(el.x), y = ev(el.y);
      if (!finitePoint(x, y)) continue;
      const px = sx(x), py = sy(y);
      shapes.push({
        key, kind: 'circle', cx: px, cy: py, r: 4,
        fill: el.hollow ? baseTheme.surface : color,
        stroke: color, strokeWidth: 1.5
      });
      if (el.label) addLabel(`label-${key}`, px + 7, py - 6, textOf(el.label), { color });
    } else if (el.kind === 'line') {
      const fx = ev(el.from[0]), fy = ev(el.from[1]), tx = ev(el.to[0]), ty = ev(el.to[1]);
      if (!finitePoint(fx, fy) || !finitePoint(tx, ty)) continue;
      const a: [number, number] = [sx(fx), sy(fy)];
      const b: [number, number] = [sx(tx), sy(ty)];
      shapes.push({
        key, kind: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1],
        stroke: color, strokeWidth: el.width ?? 1.5, dashed: el.dashed
      });
      if (el.arrow) {
        addArrowHead(shapes, `${key}-end`, a, b, color);
        if (el.arrow === 'both') addArrowHead(shapes, `${key}-start`, b, a, color);
      }
      if (el.label) addLabel(`label-${key}`, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 6, textOf(el.label), { anchor: 'middle', color });
    } else if (el.kind === 'curve') {
      const from = ev(el.from ?? (el.exprX ? 0 : view.xMin));
      const to = ev(el.to ?? (el.exprX ? 1 : view.xMax));
      if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) continue;
      const { segments, validPoints } = sampleCurveSegments(el.expr, from, to, el.exprX);
      const asPath = options.curveKind === 'path';
      segments.forEach((points, i) => {
        if (asPath) {
          const d = points.split(' ').map((pair, idx) => `${idx === 0 ? 'M' : 'L '}${pair.replace(',', ' ')}`).join(' ');
          shapes.push({
            key: segments.length > 1 ? `${key}-${i}` : key,
            kind: 'path', d, stroke: color, strokeWidth: el.width ?? 1.8, dashed: el.dashed
          });
        } else {
          shapes.push({
            key: segments.length > 1 ? `${key}-${i}` : key,
            kind: 'polyline', points, stroke: color, strokeWidth: el.width ?? 1.8, dashed: el.dashed
          });
        }
      });
      if (el.label && validPoints.length) {
        const mid = validPoints[Math.floor(validPoints.length / 2)];
        addLabel(`label-${key}`, mid[0], mid[1] - 7, textOf(el.label), { anchor: 'middle', color });
      }
    } else if (el.kind === 'region') {
      let polyPoints: Array<[number, number]> = [];
      let centroid: [number, number] | null = null;
      if (el.points) {
        polyPoints = el.points.map(([xe, ye]) => [ev(xe), ev(ye)]);
      } else if (el.between) {
        const from = ev(el.between.from), to = ev(el.between.to);
        if (!Number.isFinite(from) || !Number.isFinite(to) || to === from) continue;
        const topPts: Array<[number, number]> = [];
        const bottomPts: Array<[number, number]> = [];
        for (let i = 0; i <= 64; i++) {
          const x = from + ((to - from) * i) / 64;
          const yTop = ev(el.between.top, { x });
          const yBottom = ev(el.between.bottom, { x });
          if (Number.isFinite(yTop)) topPts.push([x, yTop]);
          if (Number.isFinite(yBottom)) bottomPts.push([x, yBottom]);
        }
        polyPoints = [...topPts, ...bottomPts.reverse()];
        const mid = topPts[Math.floor(topPts.length / 2)];
        if (mid) {
          const ym = (ev(el.between.top, { x: mid[0] }) + ev(el.between.bottom, { x: mid[0] })) / 2;
          if (Number.isFinite(ym)) centroid = [sx(mid[0]), sy(ym)];
        }
      } else if (el.betweenY) {
        const from = ev(el.betweenY.from), to = ev(el.betweenY.to);
        if (!Number.isFinite(from) || !Number.isFinite(to) || to === from) continue;
        const leftPts: Array<[number, number]> = [];
        const rightPts: Array<[number, number]> = [];
        for (let i = 0; i <= 64; i++) {
          const y = from + ((to - from) * i) / 64;
          const xLeft = ev(el.betweenY.left, { y });
          const xRight = ev(el.betweenY.right, { y });
          if (Number.isFinite(xLeft)) leftPts.push([xLeft, y]);
          if (Number.isFinite(xRight)) rightPts.push([xRight, y]);
        }
        polyPoints = [...leftPts, ...rightPts.reverse()];
        const mid = leftPts[Math.floor(leftPts.length / 2)];
        if (mid) {
          const xm = (ev(el.betweenY.left, { y: mid[1] }) + ev(el.betweenY.right, { y: mid[1] })) / 2;
          if (Number.isFinite(xm)) centroid = [sx(xm), sy(mid[1])];
        }
      }
      const mapped = polyPoints.map(([x, y]) => [sx(x), sy(y)] as [number, number]).filter(([x, y]) => finitePoint(x, y));
      if (mapped.length >= 3) {
        shapes.push({
          key, kind: 'polygon', points: pointsText(mapped),
          fill: colorOf(el.fill ?? el.color, 'accent'),
          stroke: el.color ? color : undefined,
          strokeWidth: el.color ? 1 : undefined,
          opacity: el.opacity ?? 0.24
        });
        if (el.label) {
          if (!centroid) {
            const avg = mapped.reduce((acc, [x, y]) => [acc[0] + x, acc[1] + y], [0, 0]);
            centroid = [avg[0] / mapped.length, avg[1] / mapped.length];
          }
          addLabel(`label-${key}`, centroid[0], centroid[1], textOf(el.label), { anchor: 'middle', color, weight: 600 });
        }
      }
    } else if (el.kind === 'sector') {
      const cx = ev(el.cx), cy = ev(el.cy), r = ev(el.r);
      const innerR = el.innerR === undefined ? 0 : ev(el.innerR);
      const start = ev(el.startAngle), end = ev(el.endAngle);
      if (!finitePoint(cx, cy) || !Number.isFinite(r) || r <= 0 || !Number.isFinite(innerR) || innerR < 0) continue;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start === end) continue;
      const span = end - start;
      const stepsCount = Math.min(72, Math.max(8, Math.ceil(Math.abs(span) / 5)));
      const outer: Array<[number, number]> = [];
      for (let i = 0; i <= stepsCount; i++) {
        const angle = ((start + (span * i) / stepsCount) * Math.PI) / 180;
        outer.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
      }
      const pts: Array<[number, number]> = [...outer];
      if (innerR > 0) {
        for (let i = stepsCount; i >= 0; i--) {
          const angle = ((start + (span * i) / stepsCount) * Math.PI) / 180;
          pts.push([cx + innerR * Math.cos(angle), cy + innerR * Math.sin(angle)]);
        }
      } else {
        pts.push([cx, cy]);
      }
      const mapped = pts.map(([x, y]) => [sx(x), sy(y)] as [number, number]).filter(([x, y]) => finitePoint(x, y));
      if (mapped.length >= 3) {
        const fillCol = colorOf(el.fill ?? el.color, 'accent');
        shapes.push({
          key, kind: 'polygon', points: pointsText(mapped),
          fill: fillCol, stroke: el.color ? color : fillCol,
          opacity: el.opacity ?? 0.25, strokeWidth: 1
        });
        if (el.label) {
          const midAngle = ((start + span / 2) * Math.PI) / 180;
          const midR = innerR > 0 ? (innerR + r) / 2 : r * 0.62;
          addLabel(`label-${key}`, sx(cx + midR * Math.cos(midAngle)), sy(cy + midR * Math.sin(midAngle)), textOf(el.label), { anchor: 'middle', color });
        }
      }
    } else if (el.kind === 'arc') {
      const cx = ev(el.cx), cy = ev(el.cy), r = ev(el.r);
      const start = ev(el.startAngle), end = ev(el.endAngle);
      if (!finitePoint(cx, cy) || !Number.isFinite(r) || r <= 0 || !Number.isFinite(start) || !Number.isFinite(end) || start === end) continue;
      const span = end - start;
      const stepsCount = Math.min(72, Math.max(8, Math.ceil(Math.abs(span) / 5)));
      const pts: Array<[number, number]> = [];
      for (let i = 0; i <= stepsCount; i++) {
        const angle = ((start + (span * i) / stepsCount) * Math.PI) / 180;
        pts.push([sx(cx + r * Math.cos(angle)), sy(cy + r * Math.sin(angle))]);
      }
      if (pts.length > 1) {
        shapes.push({ key, kind: 'polyline', points: pointsText(pts), stroke: color, strokeWidth: el.width ?? 1.8, dashed: el.dashed });
        if (el.label) {
          const mid = pts[Math.floor(pts.length / 2)];
          addLabel(`label-${key}`, mid[0], mid[1] - 7, textOf(el.label), { anchor: 'middle', color });
        }
      }
    } else if (el.kind === 'label') {
      const x = ev(el.x), y = ev(el.y);
      if (!finitePoint(x, y)) continue;
      const anchor = el.align === 'left' ? 'start' : el.align === 'right' ? 'end' : el.align === 'center' ? 'middle' : 'start';
      addLabel(key, sx(x), sy(y), textOf(el.text), { anchor, color });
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
      if (!finitePoint(x0, y0) || !Number.isFinite(cw) || cw <= 0 || !Number.isFinite(ch) || ch <= 0) continue;
      for (let i = 0; i < n; i++) {
        const xa = sx(x0 + i * cw), xb = sx(x0 + (i + 1) * cw);
        const ya = sy(y0 - ch / 2), yb = sy(y0 + ch / 2);
        if (![xa, xb, ya, yb].every(Number.isFinite)) continue;
        const active = lo <= hi && i >= lo && i <= hi;
        shapes.push({
          key: `${key}-cell-${i}`, kind: 'rect',
          x: Math.min(xa, xb) + 1.5, y: Math.min(ya, yb) + 1.5,
          width: Math.max(1, Math.abs(xb - xa) - 3), height: Math.max(1, Math.abs(yb - ya) - 3),
          rx: 4,
          fill: active ? baseTheme.seqActiveFill : baseTheme.surface,
          stroke: i === mid ? palette.accent : active ? baseTheme.inkMuted : baseTheme.rule,
          strokeWidth: i === mid ? 2.2 : 1,
          opacity: active ? 1 : 0.45
        });
        addLabel(
          `${key}-cell-label-${i}`,
          (Math.min(xa, xb) + Math.max(xa, xb)) / 2,
          (Math.min(ya, yb) + Math.max(ya, yb)) / 2 + 3.5,
          formatDiagramNumber(ev(el.items[i])),
          { anchor: 'middle', color: active ? baseTheme.ink : baseTheme.inkMuted, size: 11, weight: i === mid ? 700 : 500, fixed: true, priority: 'essential', maxChars: 8 }
        );
      }
      if (el.label) addLabel(`label-${key}`, sx(x0), sy(y0 + ch / 2) - 5, textOf(el.label), { anchor: 'start', color });
    } else if (el.kind === 'vector') {
      const fx = ev(el.from[0]), fy = ev(el.from[1]), tx = ev(el.to[0]), ty = ev(el.to[1]);
      if (!finitePoint(fx, fy) || !finitePoint(tx, ty)) continue;
      const a: [number, number] = [sx(fx), sy(fy)];
      const b: [number, number] = [sx(tx), sy(ty)];
      if (el.showComponents) {
        const corner: [number, number] = [b[0], a[1]];
        shapes.push({ key: `${key}-cx`, kind: 'line', x1: a[0], y1: a[1], x2: corner[0], y2: corner[1], stroke: baseTheme.inkMuted, strokeWidth: 1, dashed: true, opacity: 0.7 });
        shapes.push({ key: `${key}-cy`, kind: 'line', x1: corner[0], y1: corner[1], x2: b[0], y2: b[1], stroke: baseTheme.inkMuted, strokeWidth: 1, dashed: true, opacity: 0.7 });
      }
      shapes.push({ key, kind: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: color, strokeWidth: el.width ?? 2, dashed: el.dashed, opacity: el.opacity });
      addArrowHead(shapes, key, a, b, color);
      if (el.label) addLabel(`label-${key}`, (a[0] + b[0]) / 2 + 6, (a[1] + b[1]) / 2 - 6, textOf(el.label), { anchor: 'start', color, weight: 600 });
    } else if (el.kind === 'vectorField') {
      const samples = sampleDiagramVectorField(el, (expr, extra) => ev(expr, extra), {
        xMin: view.xMin, xMax: view.xMax, yMin: view.yMin, yMax: view.yMax
      });
      if (samples.length === 0) continue;
      const cols = Math.max(3, Math.min(12, Math.round(el.cols ?? 7)));
      const rows = Math.max(3, Math.min(12, Math.round(el.rows ?? 7)));
      const maxArrow = Math.min(width / cols, height / rows) * 0.46;
      const maxMagnitude = Math.max(1e-9, ...samples.map((sample) => sample.magnitude));
      samples.forEach((sample, i) => {
        if (sample.magnitude < 1e-9) return;
        const px = sx(sample.x), py = sy(sample.y);
        if (!finitePoint(px, py)) return;
        const factor = el.normalize ? 1 : sample.magnitude / maxMagnitude;
        const len = Math.max(2.5, Math.min(maxArrow * 1.6, maxArrow * factor * (el.scale ?? 1)));
        if (len < 1.2) return;
        const tip: [number, number] = [px + (sample.dx / sample.magnitude) * len, py - (sample.dy / sample.magnitude) * len];
        const segKey = `${key}-${i}`;
        shapes.push({ key: segKey, kind: 'line', x1: px, y1: py, x2: tip[0], y2: tip[1], stroke: color, strokeWidth: 1.2, opacity: el.opacity ?? 0.85 });
        addArrowHead(shapes, segKey, [px, py], tip, color, 4.5);
      });
      if (el.label) addLabel(`label-${key}`, left + 4, top - 8, textOf(el.label), { anchor: 'start', color, weight: 600 });
    } else if (el.kind === 'bar') {
      const x = ev(el.x), y = ev(el.y), w = ev(el.width), h = ev(el.height);
      if (![x, y, w, h].every(Number.isFinite) || w === 0) continue;
      const p1: [number, number] = [sx(x), sy(y)];
      const p2: [number, number] = [sx(x + w), sy(y + h)];
      if (!finitePoint(p1[0], p1[1]) || !finitePoint(p2[0], p2[1])) continue;
      const rx = Math.min(p1[0], p2[0]), ry = Math.min(p1[1], p2[1]);
      const rw = Math.max(1, Math.abs(p2[0] - p1[0])), rh = Math.max(1, Math.abs(p2[1] - p1[1]));
      shapes.push({ key, kind: 'rect', x: rx, y: ry, width: rw, height: rh, rx: 3, fill: color, stroke: color, strokeWidth: 1, opacity: el.opacity ?? 0.72 });
      if (el.label) addLabel(`label-${key}`, rx + rw / 2, ry - 4, textOf(el.label), { anchor: 'middle', color, weight: 600 });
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
        if (![xa, xb, ya, yb].every(Number.isFinite)) return;
        const rx = Math.min(xa, xb), ry = Math.min(ya, yb), rw = Math.max(1, Math.abs(xb - xa)), rh = Math.max(1, Math.abs(yb - ya));
        shapes.push({ key: `${key}-${r}-${c}`, kind: 'rect', x: rx + 0.8, y: ry + 0.8, width: Math.max(1, rw - 1.6), height: Math.max(1, rh - 1.6), rx: 3, fill: baseTheme.surface, stroke: color, strokeWidth: 1, opacity: 0.96 });
        addLabel(`${key}-v-${r}-${c}`, rx + rw / 2, ry + rh / 2 + 3.5, typeof cell === 'number' ? formatDiagramNumber(cell) : textOf(cell), { anchor: 'middle', color: baseTheme.ink, size: 10.5, weight: 500, fixed: true, priority: 'essential', maxChars: 8 });
      }));
      if (el.label) addLabel(`label-${key}`, sx(x0), sy(y0) - 5, textOf(el.label), { anchor: 'start', color });
    } else if (el.kind === 'trace') {
      const at = ev(el.at);
      if (!Number.isFinite(at)) continue;
      const y = ev(el.expr, { x: at });
      if (!finitePoint(at, y)) continue;
      const px = sx(at), py = sy(y);
      const span = (el.to !== undefined ? ev(el.to) : view.xMax) - (el.from !== undefined ? ev(el.from) : view.xMin);
      if (el.tangent && Number.isFinite(span)) {
        const h = Math.max(1e-5, Math.abs(span) / 5000);
        const slope = (ev(el.expr, { x: at + h }) - y) / h;
        if (Number.isFinite(slope)) {
          const dx = Math.abs(span) * 0.18;
          const a: [number, number] = [sx(at - dx), sy(y - slope * dx)];
          const b: [number, number] = [sx(at + dx), sy(y + slope * dx)];
          if (finitePoint(a[0], a[1]) && finitePoint(b[0], b[1])) {
            shapes.push({ key: `${key}-tangent`, kind: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: palette.orange, strokeWidth: 1.4, dashed: true });
            addArrowHead(shapes, `${key}-dir`, [px, py], [(px + b[0]) / 2, (py + b[1]) / 2], palette.orange);
            addLabel(`${key}-tangent-label`, b[0] + 3, b[1] - 4, `斜率 ${formatDiagramNumber(slope)}`, { anchor: 'start', color: palette.orange, size: 9.5 });
          }
        }
      }
      shapes.push({ key, kind: 'circle', cx: px, cy: py, r: 5, fill: color, stroke: baseTheme.surface, strokeWidth: 1.6 });
      if (el.label) addLabel(`label-${key}`, px + 8, py - 7, textOf(el.label), { anchor: 'start', color, weight: 600 });
    } else if (el.kind === 'node') {
      const pos = nodePositions.get(el.id);
      if (!pos) continue;
      const px = sx(pos.x), py = sy(pos.y);
      if (!finitePoint(px, py)) continue;
      const stateStyle = pos.state ? baseTheme.stateColors[pos.state] : undefined;
      const nodeColor = stateStyle?.stroke ?? colorOf(pos.color, 'accent');
      const nodeFill = stateStyle?.fill ?? baseTheme.surface;
      if (pos.shape === 'circle') {
        shapes.push({ key, kind: 'circle', cx: px, cy: py, r: 17, fill: nodeFill, stroke: nodeColor, strokeWidth: 1.8 });
      } else {
        const labelLen = Array.from(pos.label).length;
        const w = Math.max(42, Math.min(160, labelLen * 11 + 18));
        shapes.push({ key, kind: 'rect', x: px - w / 2, y: py - 14, width: w, height: 28, rx: 7, fill: nodeFill, stroke: nodeColor, strokeWidth: 1.8, opacity: 1 });
      }
      addLabel(`label-${key}`, px, py + 3.5, pos.label, { anchor: 'middle', color: baseTheme.ink, size: 10.5, weight: 600, fixed: true, priority: 'essential', maxChars: 12 });
    } else if (el.kind === 'edge') {
      const a = nodePositions.get(el.from);
      const b = nodePositions.get(el.to);
      if (!a || !b) continue;
      const ax = sx(a.x), ay = sy(a.y), bx = sx(b.x), by = sy(b.y);
      if (!finitePoint(ax, ay) || !finitePoint(bx, by)) continue;
      if (el.from === el.to) {
        // Self-loop arc above the node
        const loopR = 16;
        const d = `M ${fmt(ax - 8)} ${fmt(ay - 14)} C ${fmt(ax - 18)} ${fmt(ay - 38)} ${fmt(ax + 18)} ${fmt(ay - 38)} ${fmt(ax + 8)} ${fmt(ay - 14)}`;
        shapes.push({ key, kind: 'path', d, stroke: color, strokeWidth: 1.5, dashed: el.dashed });
        if (el.directed) addArrowHead(shapes, key, [ax + 12, ay - 24], [ax + 8, ay - 14], color, 5.5);
        if (el.label) addLabel(`label-${key}`, ax, ay - loopR - 20, textOf(el.label), { anchor: 'middle', color });
        continue;
      }
      const clipped = clipDiagramEdgeEndpoints(ax, ay, a.label, a.shape, bx, by, b.label, b.shape);
      const pairKey = [el.from, el.to].sort().join('\u0000');
      const isBidirectional = (edgePairCounts.get(pairKey) ?? 0) > 1;
      if (isBidirectional) {
        const dx = clipped.end[0] - clipped.start[0];
        const dy = clipped.end[1] - clipped.start[1];
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const curve = Math.min(20, Math.max(10, len * 0.14));
        const cx = (clipped.start[0] + clipped.end[0]) / 2 + nx * curve;
        const cy = (clipped.start[1] + clipped.end[1]) / 2 + ny * curve;
        const d = `M ${fmt(clipped.start[0])} ${fmt(clipped.start[1])} Q ${fmt(cx)} ${fmt(cy)} ${fmt(clipped.end[0])} ${fmt(clipped.end[1])}`;
        shapes.push({ key, kind: 'path', d, stroke: color, strokeWidth: 1.5, dashed: el.dashed });
        if (el.directed) addArrowHead(shapes, key, [cx, cy], clipped.end, color, 6);
        if (el.label) addLabel(`label-${key}`, (clipped.start[0] + 2 * cx + clipped.end[0]) / 4, (clipped.start[1] + 2 * cy + clipped.end[1]) / 4 - 4, textOf(el.label), { anchor: 'middle', color });
      } else {
        shapes.push({ key, kind: 'line', x1: clipped.start[0], y1: clipped.start[1], x2: clipped.end[0], y2: clipped.end[1], stroke: color, strokeWidth: 1.5, dashed: el.dashed });
        if (el.directed) addArrowHead(shapes, key, clipped.start, clipped.end, color, 6);
        if (el.label) addLabel(`label-${key}`, (clipped.start[0] + clipped.end[0]) / 2, (clipped.start[1] + clipped.end[1]) / 2 - 6, textOf(el.label), { anchor: 'middle', color });
      }
    }
  }

  const coreLabels = labels.filter((label) => label.priority === 'core');
  const allowedCore = spec.density === 'detailed' || showAllLabels ? coreLabels : coreLabels.slice(0, 6);
  const allowedCoreKeys = new Set(allowedCore.map((label) => label.key));
  const keptLabels = labels.filter((label) => label.priority !== 'core' || allowedCoreKeys.has(label.key));

  return {
    width: W,
    height: H,
    background: baseTheme.surface,
    halo: baseTheme.halo,
    shapes,
    labels: avoidLabelOverlap(keptLabels, W, H),
    totalCoreLabels: coreLabels.length,
    hiddenLabelCount: coreLabels.length - allowedCore.length
  };
}
