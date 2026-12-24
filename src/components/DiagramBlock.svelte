<script lang="ts">
  import { untrack } from 'svelte';
  import {
    cleanDiagramLabel,
    clipDiagramEdgeEndpoints,
    compileDiagramExpression,
    downloadSvgFigure,
    formatDiagramNumber,
    interpolateDiagramText,
    layoutDiagramGraph,
    renderDiagramSvgString,
    safeFigureFilename,
    sampleDiagramVectorField,
    type DiagramColor,
    type DiagramElement,
    type DiagramSpec
  } from '../lib';

  interface Props {
    spec: DiagramSpec;
    compact?: boolean;
    /** Starts with annotation labels hidden (used by recall practice copies). */
    initialHideLabels?: boolean;
  }

  let { spec, compact = false, initialHideLabels }: Props = $props();

  const W = 420;
  const H = 300;

  const COLOR: Record<DiagramColor, string> = {
    accent: 'var(--accent, #2f7d65)',
    blue: 'var(--blue-600, #2f6fb0)',
    green: 'var(--green-700, #2c7a5b)',
    red: 'var(--danger, #b42318)',
    orange: 'var(--brass, #b7791f)',
    purple: '#6b4fa0',
    gray: 'var(--ink-3, #667085)'
  };

  function defaultsForParams(): Record<string, number> {
    return Object.fromEntries(spec.params.map((param) => [param.id, param.value]));
  }

  function paramsForStep(index: number): Record<string, number> {
    const values = defaultsForParams();
    if (index < 0) return values;
    for (let i = 0; i <= index && i < spec.steps.length; i++) {
      const step = spec.steps[i];
      if (step.params) Object.assign(values, step.params);
    }
    return values;
  }

  function labelHiddenForStep(index: number): boolean {
    let hidden = Boolean(spec.hideLabels);
    if (index < 0) return hidden;
    for (let i = 0; i <= index && i < spec.steps.length; i++) {
      const value = spec.steps[i].hideLabels;
      if (value !== undefined) hidden = value;
    }
    return hidden;
  }

  const hasOverview = $derived(spec.steps.some((step) => step.show?.length || step.hide?.length));
  let overview = $state(untrack(() => spec.steps.some((step) => step.show?.length || step.hide?.length)));
  let stepIndex = $state(0);
  let paramValues = $state<Record<string, number>>(untrack(() => overview ? defaultsForParams() : paramsForStep(0)));
  let labelsHidden = $state(untrack(() => initialHideLabels ?? (overview ? labelHiddenForStep(-1) : labelHiddenForStep(0))));
  let revealedLabels = $state<Set<string>>(new Set());
  let playing = $state(false);
  let zoomed = $state(false);
  let showTicks = $state(untrack(() => spec.density === 'detailed'));
  let showAllLabels = $state(untrack(() => spec.density === 'detailed'));
  const hasAnimation = $derived(Boolean(spec.animation));
  let animElapsed = 0;
  let animPlaying = $state(untrack(() => Boolean(spec.animation?.autoplay)));
  const animHint = $derived(
    spec.animation
      ? `动态演示 · ${spec.params.find((param) => param.id === spec.animation!.param)?.label ?? spec.animation.param}`
      : ''
  );

  const expressionCache = new Map<string, (scope: Record<string, number>) => number>();
  const mapper = $derived(buildMapper(spec));
  const hasLabels = $derived(
    spec.elements.some((el) => {
      if (el.label !== undefined) return true;
      return el.kind === 'label' || el.kind === 'node';
    })
  );
  const anyInteractiveParam = $derived(spec.params.some((param) => param.interactive !== false));
  const hasSteps = $derived(spec.steps.length > 0);
  const needsControls = $derived(hasSteps || hasAnimation || anyInteractiveParam || hasLabels);

  function buildMapper(s: DiagramSpec) {
    const isGraph = s.type === 'graph';
    const pad = isGraph ? { l: 24, r: 24, t: 22, b: 22 } : { l: 44, r: 18, t: 22, b: 34 };
    const availW = W - pad.l - pad.r;
    const availH = H - pad.t - pad.b;
    const { xMin, xMax, yMin, yMax, equalAspect } = s.view;
    if (equalAspect) {
      const scale = Math.min(availW / (xMax - xMin), availH / (yMax - yMin));
      const width = (xMax - xMin) * scale;
      const height = (yMax - yMin) * scale;
      const left = pad.l + (availW - width) / 2;
      const top = pad.t + (availH - height) / 2;
      return {
        left,
        top,
        width,
        height,
        sx: (x: number) => left + (x - xMin) * scale,
        sy: (y: number) => top + height - (y - yMin) * scale
      };
    }
    return {
      left: pad.l,
      top: pad.t,
      width: availW,
      height: availH,
      sx: (x: number) => pad.l + ((x - xMin) / (xMax - xMin)) * availW,
      sy: (y: number) => pad.t + availH - ((y - yMin) / (yMax - yMin)) * availH
    };
  }

  function ev(expr: number | string | undefined, extra: Record<string, number> = {}): number {
    if (expr === undefined) return NaN;
    if (typeof expr === 'number') return Number.isFinite(expr) ? expr : NaN;
    const scope = { ...paramValues, ...extra };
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
  }

  function text(template: string): string {
    return interpolateDiagramText(template, (expr) => ev(expr));
  }

  function visibleIdsForStep(index: number): Set<string> | null {
    const hasVisibilityRules = spec.steps.some((step) => step.show?.length || step.hide?.length);
    if (!hasVisibilityRules) return null;
    const ids = new Set<string>();
    for (const el of spec.elements) if (el.id) ids.add(el.id);
    for (let i = 0; i <= index && i < spec.steps.length; i++) {
      for (const id of spec.steps[i].hide ?? []) ids.delete(id);
      for (const id of spec.steps[i].show ?? []) ids.add(id);
    }
    return ids;
  }

  let visibleIds = $derived(overview ? null : visibleIdsForStep(stepIndex));
  const stepPosition = $derived(overview ? -1 : stepIndex);

  interface RenderShape {
    key: string;
    kind: 'polygon' | 'polyline' | 'path' | 'circle' | 'rect' | 'line';
    points?: string;
    d?: string;
    cx?: number;
    cy?: number;
    r?: number;
    x?: number;
    y?: number;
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

  interface RenderLabel {
    key: string;
    x: number;
    y: number;
    text: string;
    anchor: 'start' | 'middle' | 'end';
    color?: string;
    size?: number;
    weight?: number;
    masked?: boolean;
    fixed?: boolean;
    priority?: 'essential' | 'core' | 'aux';
    fullText?: string;
  }

  function finitePoint(x: number, y: number): boolean {
    return Number.isFinite(x) && Number.isFinite(y);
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
    const size = label.size ?? 11;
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

  function avoidLabelOverlap(labels: RenderLabel[]): RenderLabel[] {
    const offsets: Array<[number, number]> = [
      [0, 0], [0, -14], [0, 14], [14, 0], [-14, 0],
      [16, -12], [-16, -12], [16, 12], [-16, 12],
      [0, -28], [0, 28], [28, 0], [-28, 0]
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

  function pointsText(points: Array<[number, number]>): string {
    return points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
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
    const tip = to;
    const left = [to[0] - ux * size - uy * size * 0.45, to[1] - uy * size + ux * size * 0.45] as [number, number];
    const right = [to[0] - ux * size + uy * size * 0.45, to[1] - uy * size - ux * size * 0.45] as [number, number];
    shapes.push({
      key: key + '-head',
      kind: 'polygon',
      points: pointsText([tip, left, right]),
      fill: color,
      stroke: color,
      strokeWidth: 0.8
    });
  }

  function addLineArrow(
    shapes: RenderShape[],
    key: string,
    a: [number, number],
    b: [number, number],
    color: string,
    both: boolean
  ) {
    addArrowHead(shapes, key + '-end', a, b, color);
    if (both) addArrowHead(shapes, key + '-start', b, a, color);
  }

  function sampleCurve(
    expr: string,
    from: number,
    to: number,
    count = 64,
    exprX?: string
  ): Array<[number, number]> {
    const pts: Array<[number, number]> = [];
    if (!Number.isFinite(from) || !Number.isFinite(to) || to === from) return pts;
    for (let i = 0; i <= count; i++) {
      const t = from + ((to - from) * i) / count;
      const scope: Record<string, number> = exprX ? { t } : { x: t };
      const x = exprX ? ev(exprX, scope) : t;
      const y = ev(expr, scope);
      if (Number.isFinite(x) && Number.isFinite(y)) pts.push([x, y]);
      else if (pts.length > 1) {
        // Break the stroke at a non-finite hole by moving on; tiny gaps are acceptable here.
        pts.push([NaN, NaN]);
      }
    }
    return pts;
  }

  function splitFinitePolylines(points: Array<[number, number]>, sx: (x: number) => number, sy: (y: number) => number): string[] {
    const lines: string[] = [];
    let current: string[] = [];
    for (const [x, y] of points) {
      if (!finitePoint(x, y)) {
        if (current.length > 1) lines.push(current.join(' L '));
        current = [];
        continue;
      }
      const px = sx(x);
      const py = sy(y);
      if (!finitePoint(px, py)) {
        if (current.length > 1) lines.push(current.join(' L '));
        current = [];
        continue;
      }
      current.push(`${current.length === 0 ? 'M' : ''}${px.toFixed(1)} ${py.toFixed(1)}`);
    }
    if (current.length > 1) lines.push(current.join(' L '));
    return lines;
  }

  let model = $derived.by(() => {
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
      const masked = labelsHidden && (opts.maskable ?? true) && !revealedLabels.has(key);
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
        weight: opts.weight,
        masked,
        fixed: opts.fixed,
        priority: opts.priority ?? 'core'
      });
    };

    const plot = spec.type === 'plot';
    const view = spec.view;

    // Grid & axes for plot diagrams.
    if (plot) {
      const gridColor = 'var(--rule, #d9ddd7)';
      if (view.grid) {
        for (let i = 1; i <= 3; i++) {
          const t = i / 4;
          const gx = mapper.left + mapper.width * t;
          const gy = mapper.top + mapper.height * t;
          shapes.push({ key: `grid-v-${i}`, kind: 'line', x1: gx, y1: mapper.top, x2: gx, y2: mapper.top + mapper.height, stroke: gridColor, strokeWidth: 0.7, opacity: 0.55 });
          shapes.push({ key: `grid-h-${i}`, kind: 'line', x1: mapper.left, y1: gy, x2: mapper.left + mapper.width, y2: gy, stroke: gridColor, strokeWidth: 0.7, opacity: 0.55 });
        }
      }
      const showZeroX = view.yMin <= 0 && view.yMax >= 0;
      const showZeroY = view.xMin <= 0 && view.xMax >= 0;
      const axisColor = 'var(--ink-3, #667085)';
      const yAxisX = showZeroY ? mapper.sx(0) : mapper.left;
      const xAxisY = showZeroX ? mapper.sy(0) : mapper.top + mapper.height;
      shapes.push({ key: 'axis-y', kind: 'line', x1: yAxisX, y1: mapper.top, x2: yAxisX, y2: mapper.top + mapper.height, stroke: axisColor, strokeWidth: 1 });
      shapes.push({ key: 'axis-x', kind: 'line', x1: mapper.left, y1: xAxisY, x2: mapper.left + mapper.width, y2: xAxisY, stroke: axisColor, strokeWidth: 1 });
      // Sparse ticks with values on the x/y axes.
      for (let i = 0; i <= 4; i++) {
        const t = i / 4;
        const xVal = view.xMin + (view.xMax - view.xMin) * t;
        const yVal = view.yMin + (view.yMax - view.yMin) * t;
        const px = mapper.left + mapper.width * t;
        const py = mapper.top + mapper.height * (1 - t);
        shapes.push({ key: `tick-x-${i}`, kind: 'line', x1: px, y1: xAxisY - 3, x2: px, y2: xAxisY + 3, stroke: axisColor, strokeWidth: 1 });
        shapes.push({ key: `tick-y-${i}`, kind: 'line', x1: yAxisX - 3, y1: py, x2: yAxisX + 3, y2: py, stroke: axisColor, strokeWidth: 1 });
        if (showTicks) {
          addLabel(`tick-label-x-${i}`, px, xAxisY + 13, formatDiagramNumber(xVal), { anchor: 'middle', color: axisColor, size: 8.5, maskable: false, fixed: true, priority: 'aux', maxChars: 8 });
          addLabel(`tick-label-y-${i}`, yAxisX - 6, py + 3, formatDiagramNumber(yVal), { anchor: 'end', color: axisColor, size: 8.5, maskable: false, fixed: true, priority: 'aux', maxChars: 8 });
        }
      }
      if (view.xLabel) addLabel('view-x-label', mapper.left + mapper.width - 2, xAxisY + 25, view.xLabel, { anchor: 'end', color: axisColor, size: 10, maskable: false, fixed: true, priority: 'essential', maxChars: 12 });
      if (view.yLabel) addLabel('view-y-label', yAxisX + 7, mapper.top + 8, view.yLabel, { anchor: 'start', color: axisColor, size: 10, maskable: false, fixed: true, priority: 'essential', maxChars: 12 });
    }

    // Pre-compute graph node positions so edges can reference them.
    const nodePositions = new Map<string, { x: number; y: number; shape: 'circle' | 'box'; color: string; label: string; state?: 'mastered' | 'learning' | 'weak' }>();
    if (!plot) {
      const nodes = spec.elements.filter((el): el is Extract<DiagramElement, { kind: 'node' }> => el.kind === 'node');
      const edges = spec.elements.filter((el): el is Extract<DiagramElement, { kind: 'edge' }> => el.kind === 'edge');
      const auto = layoutDiagramGraph(nodes, edges);
      nodes.forEach((node, index) => {
        const fallback = auto.get(node.id) ?? {
          x: (index % Math.max(1, Math.ceil(Math.sqrt(nodes.length)))) * 30 + 20,
          y: 80 - Math.floor(index / Math.max(1, Math.ceil(Math.sqrt(nodes.length)))) * 30
        };
        const x = node.x === undefined ? fallback.x : ev(node.x);
        const y = node.y === undefined ? fallback.y : ev(node.y);
        nodePositions.set(node.id, {
          x,
          y,
          shape: node.shape ?? 'box',
          color: node.color ?? 'accent',
          label: text(node.label),
          state: node.state
        });
      });
    }

    const elements = spec.elements;
    for (let index = 0; index < elements.length; index++) {
      const el = elements[index];
      if (!visible(el)) continue;
      const key = el.id ?? `el-${index}`;
      const color = COLOR[el.color ?? 'accent'];

      if (el.kind === 'point') {
        const x = ev(el.x);
        const y = ev(el.y);
        if (!finitePoint(x, y)) continue;
        const px = mapper.sx(x);
        const py = mapper.sy(y);
        shapes.push({
          key,
          kind: 'circle',
          cx: px,
          cy: py,
          r: 4,
          fill: el.hollow ? 'var(--surface, #fff)' : color,
          stroke: color,
          strokeWidth: 1.5
        });
        if (el.label) addLabel(`label-${key}`, px + 7, py - 6, text(el.label), { color });
      } else if (el.kind === 'line') {
        const fx = ev(el.from[0]);
        const fy = ev(el.from[1]);
        const tx = ev(el.to[0]);
        const ty = ev(el.to[1]);
        if (!finitePoint(fx, fy) || !finitePoint(tx, ty)) continue;
        const a: [number, number] = [mapper.sx(fx), mapper.sy(fy)];
        const b: [number, number] = [mapper.sx(tx), mapper.sy(ty)];
        shapes.push({
          key,
          kind: 'line',
          x1: a[0],
          y1: a[1],
          x2: b[0],
          y2: b[1],
          stroke: color,
          strokeWidth: el.width ?? 1.5,
          dashed: el.dashed
        });
        if (el.arrow) addLineArrow(shapes, key, a, b, color, el.arrow === 'both');
        if (el.label) addLabel(`label-${key}`, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 6, text(el.label), { anchor: 'middle', color });
      } else if (el.kind === 'curve' || el.kind === 'region') {
        if (el.kind === 'curve') {
          const from = ev(el.from ?? (el.exprX ? 0 : view.xMin));
          const to = ev(el.to ?? (el.exprX ? 1 : view.xMax));
          if (!Number.isFinite(from) || !Number.isFinite(to)) continue;
          const points = sampleCurve(el.expr, from, to, 64, el.exprX);
          const paths = splitFinitePolylines(points, mapper.sx, mapper.sy);
          paths.forEach((d, i) => {
            shapes.push({
              key: paths.length > 1 ? `${key}-${i}` : key,
              kind: 'path',
              d,
              stroke: color,
              strokeWidth: el.width ?? 1.8,
              dashed: el.dashed
            });
          });
          if (el.label) {
            const mid = points.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y))[Math.floor(points.length / 2)];
            const sample = mid ?? points.find(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
            if (sample) addLabel(`label-${key}`, mapper.sx(sample[0]), mapper.sy(sample[1]) - 7, text(el.label), { anchor: 'middle', color });
          }
          continue;
        }
        // Region: polygon from points, between (vertical) or betweenY (horizontal).
        let polyPoints: Array<[number, number]> = [];
        let centroid: [number, number] | null = null;
        if (el.points) {
          polyPoints = el.points.map(([xe, ye]) => [ev(xe), ev(ye)]);
        } else if (el.between) {
          const from = ev(el.between.from);
          const to = ev(el.between.to);
          if (!Number.isFinite(from) || !Number.isFinite(to) || to === from) continue;
          const top: Array<[number, number]> = [];
          const bottom: Array<[number, number]> = [];
          for (let i = 0; i <= 64; i++) {
            const x = from + ((to - from) * i) / 64;
            const yTop = ev(el.between.top, { x });
            const yBottom = ev(el.between.bottom, { x });
            if (Number.isFinite(yTop)) top.push([x, yTop]);
            if (Number.isFinite(yBottom)) bottom.push([x, yBottom]);
          }
          polyPoints = [...top, ...bottom.reverse()];
          const mid = top[Math.floor(top.length / 2)];
          if (mid) centroid = [mapper.sx(mid[0]), mapper.sy((ev(el.between.top, { x: mid[0] }) + ev(el.between.bottom, { x: mid[0] })) / 2)];
        } else if (el.betweenY) {
          const from = ev(el.betweenY.from);
          const to = ev(el.betweenY.to);
          if (!Number.isFinite(from) || !Number.isFinite(to) || to === from) continue;
          const left: Array<[number, number]> = [];
          const right: Array<[number, number]> = [];
          for (let i = 0; i <= 64; i++) {
            const y = from + ((to - from) * i) / 64;
            const xLeft = ev(el.betweenY.left, { y });
            const xRight = ev(el.betweenY.right, { y });
            if (Number.isFinite(xLeft)) left.push([xLeft, y]);
            if (Number.isFinite(xRight)) right.push([xRight, y]);
          }
          polyPoints = [...left, ...right.reverse()];
          const mid = left[Math.floor(left.length / 2)];
          if (mid) centroid = [mapper.sx((ev(el.betweenY.left, { y: mid[1] }) + ev(el.betweenY.right, { y: mid[1] })) / 2), mapper.sy(mid[1])];
        }
        const mapped = polyPoints.map(([x, y]) => [mapper.sx(x), mapper.sy(y)] as [number, number]).filter(([x, y]) => finitePoint(x, y));
        if (mapped.length >= 3) {
          shapes.push({
            key,
            kind: 'polygon',
            points: pointsText(mapped),
            fill: COLOR[el.fill ?? 'accent'],
            stroke: el.color ? COLOR[el.color] : undefined,
            opacity: el.opacity ?? 0.24
          });
          if (el.label) {
            if (!centroid) {
              const avg = mapped.reduce((acc, [x, y]) => [acc[0] + x, acc[1] + y], [0, 0]);
              centroid = [avg[0] / mapped.length, avg[1] / mapped.length];
            }
            addLabel(`label-${key}`, centroid[0], centroid[1], text(el.label), { anchor: 'middle', color: color, weight: 600 });
          }
        }
      } else if (el.kind === 'sector') {
        const cx = ev(el.cx);
        const cy = ev(el.cy);
        const r = ev(el.r);
        const innerR = el.innerR === undefined ? 0 : ev(el.innerR);
        const start = ev(el.startAngle);
        const end = ev(el.endAngle);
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
        const mapped = pts.map(([x, y]) => [mapper.sx(x), mapper.sy(y)] as [number, number]).filter(([x, y]) => finitePoint(x, y));
        if (mapped.length >= 3) {
          shapes.push({
            key,
            kind: 'polygon',
            points: pointsText(mapped),
            fill: COLOR[el.fill ?? 'accent'],
            stroke: el.color ? COLOR[el.color] : COLOR[el.fill ?? 'accent'],
            opacity: el.opacity ?? 0.25,
            strokeWidth: 1
          });
          if (el.label) {
            const midAngle = ((start + span / 2) * Math.PI) / 180;
            const midR = innerR > 0 ? (innerR + r) / 2 : r * 0.62;
            addLabel(`label-${key}`, mapper.sx(cx + midR * Math.cos(midAngle)), mapper.sy(cy + midR * Math.sin(midAngle)), text(el.label), { anchor: 'middle', color });
          }
        }
      } else if (el.kind === 'arc') {
        const cx = ev(el.cx);
        const cy = ev(el.cy);
        const r = ev(el.r);
        const start = ev(el.startAngle);
        const end = ev(el.endAngle);
        if (!finitePoint(cx, cy) || !Number.isFinite(r) || r <= 0 || !Number.isFinite(start) || !Number.isFinite(end) || start === end) continue;
        const span = end - start;
        const stepsCount = Math.min(72, Math.max(8, Math.ceil(Math.abs(span) / 5)));
        const pts: Array<[number, number]> = [];
        for (let i = 0; i <= stepsCount; i++) {
          const angle = ((start + (span * i) / stepsCount) * Math.PI) / 180;
          pts.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
        }
        const mappedPreview = pts.map(([x, y]) => mapper.sx(x) + ',' + mapper.sy(y));
        if (mappedPreview.length > 1) {
          shapes.push({ key, kind: 'polyline', points: mappedPreview.join(' '), stroke: color, strokeWidth: el.width ?? 1.8, dashed: el.dashed });
          if (el.label) {
            const mid = pts[Math.floor(pts.length / 2)];
            addLabel(`label-${key}`, mapper.sx(mid[0]), mapper.sy(mid[1]) - 7, text(el.label), { anchor: 'middle', color });
          }
        }
      } else if (el.kind === 'label') {
        const x = ev(el.x);
        const y = ev(el.y);
        if (!finitePoint(x, y)) continue;
        const anchor = el.align === 'left' ? 'start' : el.align === 'right' ? 'end' : el.align === 'center' ? 'middle' : 'start';
        addLabel(key, mapper.sx(x), mapper.sy(y), text(el.text), { anchor, color });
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
          const xa = mapper.sx(x0 + i * cw);
          const xb = mapper.sx(x0 + (i + 1) * cw);
          const ya = mapper.sy(y0 - ch / 2);
          const yb = mapper.sy(y0 + ch / 2);
          if (![xa, xb, ya, yb].every(Number.isFinite)) continue;
          const active = lo <= hi && i >= lo && i <= hi;
          shapes.push({
            key: `${key}-cell-${i}`,
            kind: 'rect',
            x: Math.min(xa, xb) + 1.5,
            y: Math.min(ya, yb) + 1.5,
            width: Math.max(1, Math.abs(xb - xa) - 3),
            height: Math.max(1, Math.abs(yb - ya) - 3),
            fill: active ? 'var(--green-wash, #edf5f1)' : 'var(--surface, #fff)',
            stroke: i === mid ? 'var(--accent, #2f7d65)' : active ? 'var(--ink-3, #667085)' : 'var(--rule, #d9ddd7)',
            strokeWidth: i === mid ? 2.2 : 1,
            opacity: active ? 1 : 0.45
          });
          addLabel(
            `${key}-cell-label-${i}`,
            (Math.min(xa, xb) + Math.max(xa, xb)) / 2,
            (Math.min(ya, yb) + Math.max(ya, yb)) / 2 + 3,
            formatDiagramNumber(ev(el.items[i])),
            { anchor: 'middle', color: active ? 'var(--ink, #1d2420)' : 'var(--ink-3, #667085)', size: 11, weight: i === mid ? 700 : 500, fixed: true, priority: 'essential', maxChars: 8 }
          );
        }
        if (el.label) addLabel(`label-${key}`, mapper.sx(x0), mapper.sy(y0 + ch / 2) - 5, text(el.label), { anchor: 'start', color });
      } else if (el.kind === 'vector') {
        const fx = ev(el.from[0]);
        const fy = ev(el.from[1]);
        const tx = ev(el.to[0]);
        const ty = ev(el.to[1]);
        if (!finitePoint(fx, fy) || !finitePoint(tx, ty)) continue;
        const a: [number, number] = [mapper.sx(fx), mapper.sy(fy)];
        const b: [number, number] = [mapper.sx(tx), mapper.sy(ty)];
        if (el.showComponents) {
          const compColor = 'var(--ink-3, #667085)';
          const corner: [number, number] = [b[0], a[1]];
          shapes.push({ key: `${key}-cx`, kind: 'line', x1: a[0], y1: a[1], x2: corner[0], y2: corner[1], stroke: compColor, strokeWidth: 1, dashed: true, opacity: 0.7 });
          shapes.push({ key: `${key}-cy`, kind: 'line', x1: corner[0], y1: corner[1], x2: b[0], y2: b[1], stroke: compColor, strokeWidth: 1, dashed: true, opacity: 0.7 });
        }
        shapes.push({ key, kind: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: color, strokeWidth: el.width ?? 2, dashed: el.dashed, opacity: el.opacity });
        addArrowHead(shapes, key, a, b, color);
        if (el.label) addLabel(`label-${key}`, (a[0] + b[0]) / 2 + 6, (a[1] + b[1]) / 2 - 6, text(el.label), { anchor: 'start', color, weight: 600 });
      } else if (el.kind === 'vectorField') {
        const samples = sampleDiagramVectorField(el, (expr, extra) => ev(expr, extra), {
          xMin: view.xMin, xMax: view.xMax, yMin: view.yMin, yMax: view.yMax
        });
        if (samples.length === 0) continue;
        const cols = Math.max(3, Math.min(12, Math.round(el.cols ?? 7)));
        const rows = Math.max(3, Math.min(12, Math.round(el.rows ?? 7)));
        const maxArrow = Math.min(mapper.width / cols, mapper.height / rows) * 0.46;
        const maxMagnitude = Math.max(1e-9, ...samples.map((sample) => sample.magnitude));
        samples.forEach((sample, i) => {
          if (sample.magnitude < 1e-9) return;
          const px = mapper.sx(sample.x);
          const py = mapper.sy(sample.y);
          if (!finitePoint(px, py)) return;
          const factor = el.normalize ? 1 : sample.magnitude / maxMagnitude;
          const len = Math.max(2.5, Math.min(maxArrow * 1.6, maxArrow * factor * (el.scale ?? 1)));
          if (len < 1.2) return;
          const tip: [number, number] = [px + (sample.dx / sample.magnitude) * len, py - (sample.dy / sample.magnitude) * len];
          const segKey = `${key}-${i}`;
          shapes.push({ key: segKey, kind: 'line', x1: px, y1: py, x2: tip[0], y2: tip[1], stroke: color, strokeWidth: 1.2, opacity: el.opacity ?? 0.85 });
          addArrowHead(shapes, segKey, [px, py], tip, color, 4.5);
        });
        if (el.label) addLabel(`label-${key}`, mapper.left + 4, mapper.top - 8, text(el.label), { anchor: 'start', color, weight: 600 });
      } else if (el.kind === 'bar') {
        const x = ev(el.x);
        const y = ev(el.y);
        const w = ev(el.width);
        const h = ev(el.height);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h) || w === 0) continue;
        const p1 = [mapper.sx(x), mapper.sy(y)] as [number, number];
        const p2 = [mapper.sx(x + w), mapper.sy(y + h)] as [number, number];
        if (!finitePoint(p1[0], p1[1]) || !finitePoint(p2[0], p2[1])) continue;
        const left = Math.min(p1[0], p2[0]);
        const top = Math.min(p1[1], p2[1]);
        const width = Math.max(1, Math.abs(p2[0] - p1[0]));
        const height = Math.max(1, Math.abs(p2[1] - p1[1]));
        shapes.push({ key, kind: 'rect', x: left, y: top, width, height, fill: COLOR[el.color ?? 'accent'], stroke: color, strokeWidth: 1, opacity: el.opacity ?? 0.72 });
        if (el.label) addLabel(`label-${key}`, left + width / 2, top - 4, text(el.label), { anchor: 'middle', color, weight: 600 });
      } else if (el.kind === 'matrix') {
        const rows = el.rows;
        const cols = Math.max(...rows.map((row) => row.length));
        const cw = el.cellWidth === undefined ? 0.72 : ev(el.cellWidth);
        const ch = el.cellHeight === undefined ? 0.58 : ev(el.cellHeight);
        const x0 = el.x === undefined ? (view.xMin + view.xMax) / 2 - (cols * cw) / 2 : ev(el.x);
        const y0 = el.y === undefined ? (view.yMin + view.yMax) / 2 + (rows.length * ch) / 2 : ev(el.y);
        if (!Number.isFinite(cw) || cw <= 0 || !Number.isFinite(ch) || ch <= 0 || !Number.isFinite(x0) || !Number.isFinite(y0)) continue;
        rows.forEach((row, r) => row.forEach((cell, c) => {
          const xa = mapper.sx(x0 + c * cw);
          const xb = mapper.sx(x0 + (c + 1) * cw);
          const ya = mapper.sy(y0 - r * ch);
          const yb = mapper.sy(y0 - (r + 1) * ch);
          if (![xa, xb, ya, yb].every(Number.isFinite)) return;
          const left = Math.min(xa, xb);
          const top = Math.min(ya, yb);
          const width = Math.max(1, Math.abs(xb - xa));
          const height = Math.max(1, Math.abs(yb - ya));
          shapes.push({ key: `${key}-${r}-${c}`, kind: 'rect', x: left + 0.8, y: top + 0.8, width: width - 1.6, height: height - 1.6, fill: 'var(--surface, #fff)', stroke: color, strokeWidth: 1, opacity: 0.96 });
          addLabel(`${key}-v-${r}-${c}`, left + width / 2, top + height / 2 + 3.5, typeof cell === 'number' ? formatDiagramNumber(cell) : text(cell), { anchor: 'middle', color: 'var(--ink, #1d2420)', size: 10.5, weight: 500, fixed: true, priority: 'essential', maxChars: 8 });
        }));
        if (el.label) addLabel(`label-${key}`, mapper.sx(x0), mapper.sy(y0) - 5, text(el.label), { anchor: 'start', color });
      } else if (el.kind === 'trace') {
        const at = ev(el.at);
        if (!Number.isFinite(at)) continue;
        const y = ev(el.expr, { x: at });
        if (!finitePoint(at, y)) continue;
        const px = mapper.sx(at);
        const py = mapper.sy(y);
        const span = (el.to !== undefined ? ev(el.to) : view.xMax) - (el.from !== undefined ? ev(el.from) : view.xMin);
        if (el.tangent) {
          const h = Math.max(1e-5, Math.abs(span) / 5000);
          const slope = (ev(el.expr, { x: at + h }) - y) / h;
          if (Number.isFinite(slope)) {
            const dx = Math.abs(span) * 0.18;
            const a: [number, number] = [mapper.sx(at - dx), mapper.sy(y - slope * dx)];
            const b: [number, number] = [mapper.sx(at + dx), mapper.sy(y + slope * dx)];
            if (finitePoint(a[0], a[1]) && finitePoint(b[0], b[1])) {
              shapes.push({ key: `${key}-tangent`, kind: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: COLOR.orange, strokeWidth: 1.4, dashed: true });
              addArrowHead(shapes, `${key}-dir`, [px, py], [(px + b[0]) / 2, (py + b[1]) / 2], COLOR.orange);
              addLabel(`${key}-tangent-label`, b[0] + 3, b[1] - 4, `斜率 ${formatDiagramNumber(slope)}`, { anchor: 'start', color: COLOR.orange, size: 9.5 });
            }
          }
        }
        shapes.push({ key, kind: 'circle', cx: px, cy: py, r: 5, fill: color, stroke: 'var(--surface, #fff)', strokeWidth: 1.6 });
        if (el.label) addLabel(`label-${key}`, px + 8, py - 7, text(el.label), { anchor: 'start', color, weight: 600 });
      } else if (el.kind === 'node') {
        const pos = nodePositions.get(el.id);
        if (!pos) continue;
        const px = mapper.sx(pos.x);
        const py = mapper.sy(pos.y);
        if (!finitePoint(px, py)) continue;
        const stateColor = pos.state === 'mastered' ? 'var(--green-700, #2c7a5b)' : pos.state === 'learning' ? 'var(--brass, #b7791f)' : pos.state === 'weak' ? 'var(--danger, #b42318)' : undefined;
        const stateFill = pos.state === 'mastered' ? '#edf7f1' : pos.state === 'learning' ? '#fff8e6' : pos.state === 'weak' ? '#fbecea' : 'var(--surface, #fff)';
        const nodeColor = stateColor ?? COLOR[pos.color as DiagramColor] ?? color;
        if (pos.shape === 'circle') {
          shapes.push({ key, kind: 'circle', cx: px, cy: py, r: 16, fill: stateFill, stroke: nodeColor, strokeWidth: 1.8 });
        } else {
          const labelLen = Array.from(pos.label).length;
          const w = Math.max(34, Math.min(160, labelLen * 11 + 14));
          shapes.push({ key, kind: 'rect', x: px - w / 2, y: py - 14, width: w, height: 28, fill: stateFill, stroke: nodeColor, strokeWidth: 1.8, opacity: 1 });
        }
        addLabel(`label-${key}`, px, py + 3.5, pos.label, { anchor: 'middle', color: 'var(--ink, #1d2420)', size: 10.5, weight: 600, fixed: true, priority: 'essential', maxChars: 12 });
      } else if (el.kind === 'edge') {
        const a = nodePositions.get(el.from);
        const b = nodePositions.get(el.to);
        if (!a || !b) continue;
        const ax = mapper.sx(a.x);
        const ay = mapper.sy(a.y);
        const bx = mapper.sx(b.x);
        const by = mapper.sy(b.y);
        if (!finitePoint(ax, ay) || !finitePoint(bx, by)) continue;
        const clipped = clipDiagramEdgeEndpoints(ax, ay, a.label, a.shape, bx, by, b.label, b.shape);
        shapes.push({ key, kind: 'line', x1: clipped.start[0], y1: clipped.start[1], x2: clipped.end[0], y2: clipped.end[1], stroke: color, strokeWidth: 1.5, dashed: el.dashed });
        if (el.directed) addArrowHead(shapes, key, clipped.start, clipped.end, color, 6);
        if (el.label) addLabel(`label-${key}`, (clipped.start[0] + clipped.end[0]) / 2, (clipped.start[1] + clipped.end[1]) / 2 - 6, text(el.label), { anchor: 'middle', color });
      }
    }

    const coreLabels = labels.filter((label) => label.priority === 'core');
    const allowedCore = spec.density === 'detailed' || showAllLabels ? coreLabels : coreLabels.slice(0, 6);
    const allowedCoreKeys = new Set(allowedCore.map((label) => label.key));
    const keptLabels = labels.filter((label) => {
      if (label.priority === 'essential') return true;
      if (label.priority === 'aux') return true;
      return allowedCoreKeys.has(label.key);
    });
    const hiddenLabelCount = coreLabels.length - allowedCore.length;
    return {
      shapes,
      labels: avoidLabelOverlap(keptLabels),
      totalCoreLabels: coreLabels.length,
      hiddenLabelCount
    };
  });

  // Draw the SVG imperatively from the validated model. Svelte's block updates inside inline SVG
  // can drop newly added <text> nodes; a small action redraws shapes and labels atomically.
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function svgNode(tag: string): SVGElement {
    return document.createElementNS(SVG_NS, tag);
  }

  function setAttr(node: SVGElement, name: string, value: string | number | undefined): void {
    if (value !== undefined) node.setAttribute(name, String(value));
  }

  function drawDiagram(node: SVGElement, data: { shapes: RenderShape[]; labels: RenderLabel[] }): void {
    const existing = new Map<string, SVGElement>();
    for (const child of Array.from(node.children)) {
      const key = child.getAttribute('data-render-key');
      if (key) existing.set(key, child as SVGElement);
    }
    const used = new Set<SVGElement>();
    const ordered: SVGElement[] = [];
    const acquire = (key: string, tag: string): SVGElement => {
      let el = existing.get(key);
      if (el && (used.has(el) || el.tagName.toLowerCase() !== tag)) el = undefined;
      if (!el) el = svgNode(tag);
      el.setAttribute('data-render-key', key);
      used.add(el);
      ordered.push(el);
      return el;
    };

    const background = acquire('background', 'rect');
    setAttr(background, 'x', 0);
    setAttr(background, 'y', 0);
    setAttr(background, 'width', W);
    setAttr(background, 'height', H);
    setAttr(background, 'rx', 10);
    setAttr(background, 'fill', 'var(--surface, #fff)');

    for (const shape of data.shapes) {
      const el = acquire(`shape:${shape.key}`, shape.kind);
      setAttr(el, 'data-key', shape.key);
      if (shape.kind === 'polygon' || shape.kind === 'polyline') {
        setAttr(el, 'points', shape.points);
        setAttr(el, 'fill', shape.kind === 'polygon' ? shape.fill : 'none');
        setAttr(el, 'stroke', shape.stroke);
        setAttr(el, 'stroke-width', shape.strokeWidth ?? (shape.kind === 'polyline' ? 1.5 : 1));
        if (shape.kind === 'polyline') {
          setAttr(el, 'stroke-linecap', 'round');
          setAttr(el, 'stroke-linejoin', 'round');
        }
      } else if (shape.kind === 'path') {
        setAttr(el, 'd', shape.d);
        setAttr(el, 'fill', shape.fill ?? 'none');
        setAttr(el, 'stroke', shape.stroke);
        setAttr(el, 'stroke-width', shape.strokeWidth ?? 1.5);
        setAttr(el, 'stroke-linecap', 'round');
        setAttr(el, 'stroke-linejoin', 'round');
      } else if (shape.kind === 'circle') {
        setAttr(el, 'cx', shape.cx);
        setAttr(el, 'cy', shape.cy);
        setAttr(el, 'r', shape.r);
        setAttr(el, 'fill', shape.fill);
        setAttr(el, 'stroke', shape.stroke);
        setAttr(el, 'stroke-width', shape.strokeWidth ?? 1.5);
      } else if (shape.kind === 'rect') {
        setAttr(el, 'x', shape.x);
        setAttr(el, 'y', shape.y);
        setAttr(el, 'width', shape.width);
        setAttr(el, 'height', shape.height);
        setAttr(el, 'rx', 4);
        setAttr(el, 'fill', shape.fill);
        setAttr(el, 'stroke', shape.stroke);
        setAttr(el, 'stroke-width', shape.strokeWidth ?? 1);
      } else if (shape.kind === 'line') {
        setAttr(el, 'x1', shape.x1);
        setAttr(el, 'y1', shape.y1);
        setAttr(el, 'x2', shape.x2);
        setAttr(el, 'y2', shape.y2);
        setAttr(el, 'stroke', shape.stroke);
        setAttr(el, 'stroke-width', shape.strokeWidth ?? 1.5);
        setAttr(el, 'stroke-linecap', 'round');
      }
      if (shape.dashed) setAttr(el, 'stroke-dasharray', '5 4');
      else el.removeAttribute('stroke-dasharray');
      if (shape.opacity !== undefined) setAttr(el, 'opacity', shape.opacity);
      else el.removeAttribute('opacity');
    }

    for (const label of data.labels) {
      const el = acquire(`label:${label.key}`, 'text');
      setAttr(el, 'x', label.x);
      setAttr(el, 'y', label.y);
      setAttr(el, 'text-anchor', label.anchor);
      setAttr(el, 'fill', label.color ?? 'var(--ink, #1d2420)');
      setAttr(el, 'font-size', label.size ?? 11);
      setAttr(el, 'font-weight', label.weight ?? 500);
      setAttr(el, 'stroke', '#ffffff');
      setAttr(el, 'stroke-width', '3');
      setAttr(el, 'stroke-linejoin', 'round');
      setAttr(el, 'stroke-opacity', '0.9');
      setAttr(el, 'paint-order', 'stroke');
      if (label.masked) setAttr(el, 'class', 'masked');
      else el.removeAttribute('class');
      el.textContent = label.text;
      if (label.fullText) {
        const tooltip = svgNode('title');
        tooltip.textContent = label.fullText;
        el.appendChild(tooltip);
      }
    }

    let cursor = node.firstChild;
    for (const el of ordered) {
      if (el === cursor) cursor = cursor.nextSibling;
      else node.insertBefore(el, cursor);
    }
    while (cursor) {
      const next = cursor.nextSibling;
      cursor.remove();
      cursor = next;
    }
  }

  function diagramSvg(node: SVGElement, initial: { shapes: RenderShape[]; labels: RenderLabel[] }) {
    drawDiagram(node, initial);
    return {
      update(next: { shapes: RenderShape[]; labels: RenderLabel[] }) {
        drawDiagram(node, next);
      }
    };
  }

  function toggleLabels() {
    labelsHidden = !labelsHidden;
    revealedLabels = new Set();
  }

  interface StepPlaybackFrame {
    phase: 'hold' | 'tween';
    step: number;
    startedAt: number | null;
    duration: number;
    from: Record<string, number>;
    to: Record<string, number>;
    keys: string[];
  }

  let playRaf = 0;
  let playFrame: StepPlaybackFrame | null = null;

  function clampPlayDuration(value: number | undefined, fallback: number): number {
    const raw = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    return Math.max(250, Math.min(12000, raw));
  }

  function easeInOut(t: number): number {
    return t * t * (3 - 2 * t);
  }

  function changedParamKeys(from: Record<string, number>, to: Record<string, number>): string[] {
    return Object.keys(to).filter((key) => typeof from[key] === 'number' && Math.abs(from[key] - to[key]) > 1e-9);
  }

  function cancelStepRaf() {
    if (playRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(playRaf);
    playRaf = 0;
    playFrame = null;
  }

  function stopStepPlayback() {
    cancelStepRaf();
    playing = false;
  }

  function applyStepState(index: number) {
    const clamped = Math.max(0, Math.min(spec.steps.length - 1, index));
    animPlaying = false;
    overview = false;
    stepIndex = clamped;
    labelsHidden = labelHiddenForStep(clamped);
    revealedLabels = new Set();
  }

  function enterPlaybackStep(index: number, now: number) {
    applyStepState(index);
    const from = { ...paramValues };
    const to = paramsForStep(index);
    const keys = changedParamKeys(from, to);
    const duration = clampPlayDuration(spec.steps[index]?.duration, keys.length ? 1600 : 1400);
    if (keys.length) {
      playFrame = { phase: 'tween', step: index, startedAt: now, duration, from, to, keys };
      return;
    }
    paramValues = to;
    playFrame = { phase: 'hold', step: index, startedAt: now, duration, from: to, to, keys: [] };
  }

  function tickStepPlayback(now: number) {
    const frame = playFrame;
    if (!frame || !playing) return;
    if (frame.startedAt === null) frame.startedAt = now;
    const elapsed = Math.max(0, now - frame.startedAt);
    const t = Math.min(1, elapsed / frame.duration);
    if (frame.phase === 'tween') {
      if (frame.keys.length) {
        const eased = easeInOut(t);
        const values = { ...paramValues };
        for (const key of frame.keys) values[key] = frame.from[key] + (frame.to[key] - frame.from[key]) * eased;
        paramValues = values;
      }
      if (t < 1) {
        playRaf = requestAnimationFrame(tickStepPlayback);
        return;
      }
      paramValues = { ...frame.to };
      const last = spec.steps.length - 1;
      if (frame.step >= last) {
        stopStepPlayback();
        return;
      }
      const linger = Math.max(300, Math.min(650, clampPlayDuration(spec.steps[frame.step]?.duration, 1400) * 0.3));
      playFrame = { phase: 'hold', step: frame.step, startedAt: now, duration: linger, from: { ...paramValues }, to: { ...paramValues }, keys: [] };
      playRaf = requestAnimationFrame(tickStepPlayback);
      return;
    }
    if (t < 1) {
      playRaf = requestAnimationFrame(tickStepPlayback);
      return;
    }
    const last = spec.steps.length - 1;
    if (frame.step >= last) {
      stopStepPlayback();
      return;
    }
    enterPlaybackStep(frame.step + 1, now);
    playRaf = requestAnimationFrame(tickStepPlayback);
  }

  function startStepPlayback() {
    if (!spec.steps.length || typeof requestAnimationFrame !== 'function') return;
    const last = spec.steps.length - 1;
    const restart = overview || stepIndex >= last;
    cancelStepRaf();
    animPlaying = false;
    if (restart) {
      applyStepState(0);
      paramValues = paramsForStep(0);
    } else {
      applyStepState(stepIndex);
    }
    playing = true;
    const duration = clampPlayDuration(spec.steps[stepIndex]?.duration, 800);
    playFrame = { phase: 'hold', step: stepIndex, startedAt: null, duration, from: { ...paramValues }, to: paramsForStep(stepIndex), keys: [] };
    playRaf = requestAnimationFrame(tickStepPlayback);
  }

  function goStep(next: number) {
    stopStepPlayback();
    animPlaying = false;
    if (next < 0) {
      overview = true;
      stepIndex = 0;
      labelsHidden = labelHiddenForStep(-1);
      revealedLabels = new Set();
      paramValues = defaultsForParams();
      return;
    }
    applyStepState(next);
    paramValues = paramsForStep(stepIndex);
  }

  function setParam(id: string, raw: string) {
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    stopStepPlayback();
    paramValues = { ...paramValues, [id]: value };
    const anim = spec.animation;
    if (anim && anim.param === id) {
      animPlaying = false;
      const span = anim.to - anim.from;
      animElapsed = span === 0 ? 0 : Math.max(0, Math.min(1, (value - anim.from) / span)) * anim.duration;
    }
  }

  function toggleAnim() {
    const anim = spec.animation;
    if (!anim) return;
    if (animPlaying) {
      animPlaying = false;
      return;
    }
    stopStepPlayback();
    if (reducedMotion()) {
      animElapsed = anim.duration;
      paramValues = { ...paramValues, [anim.param]: anim.to };
      return;
    }
    if (!anim.loop && animElapsed >= anim.duration) animElapsed = 0;
    animPlaying = true;
  }

  function replayAnim() {
    const anim = spec.animation;
    if (!anim) return;
    stopStepPlayback();
    animElapsed = 0;
    paramValues = { ...paramValues, [anim.param]: anim.from };
    animPlaying = !reducedMotion();
  }

  function reset() {
    zoomed = false;
    const anim = spec.animation;
    goStep(overview ? -1 : stepIndex);
    if (anim) {
      animElapsed = 0;
      paramValues = { ...paramValues, [anim.param]: anim.from };
      animPlaying = anim.autoplay && !reducedMotion();
    }
  }

  function exportSvg() {
    const svg = renderDiagramSvgString(spec, {
      width: W,
      height: H,
      stepIndex: stepPosition,
      params: paramValues,
      hideLabels: labelsHidden
    });
    downloadSvgFigure(svg, safeFigureFilename(spec.title, '图示'));
  }

  function reducedMotion(): boolean {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function togglePlay() {
    if (playing) {
      stopStepPlayback();
      return;
    }
    if (!hasSteps) return;
    if (reducedMotion() || typeof requestAnimationFrame !== 'function') {
      // Respect reduced-motion: advance one step without running an animation loop.
      if (overview) goStep(0);
      else if (stepIndex < spec.steps.length - 1) goStep(stepIndex + 1);
      return;
    }
    startStepPlayback();
  }

  function handleKeydown(event: KeyboardEvent) {
    if (!hasSteps) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      goStep(stepPosition + 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      goStep(stepPosition - 1);
    } else if (event.key === ' ') {
      event.preventDefault();
      togglePlay();
    }
  }

  function diagramKeyboard(node: HTMLElement) {
    node.tabIndex = 0;
    node.setAttribute('role', 'group');
    node.addEventListener('keydown', handleKeydown);
    return {
      destroy() {
        node.removeEventListener('keydown', handleKeydown);
      }
    };
  }

  let autoplayStarted = false;
  $effect(() => {
    if (autoplayStarted || !hasSteps) return;
    autoplayStarted = true;
    if (spec.steps.some((step) => step.autoplay) && !reducedMotion() && typeof requestAnimationFrame === 'function') {
      startStepPlayback();
    }
  });

  $effect(() => () => cancelStepRaf());

  $effect(() => {
    const anim = spec.animation;
    if (!anim || !animPlaying) return;
    if (reducedMotion() || typeof requestAnimationFrame !== 'function') return;
    let raf = 0;
    let baseTime: number | null = null;
    const baseElapsed = animElapsed;
    const tick = (now: number) => {
      if (!animPlaying) return;
      if (baseTime === null) baseTime = now;
      animElapsed = baseElapsed + Math.max(0, now - baseTime);
      const rawProgress = animElapsed / anim.duration;
      const progress = anim.loop ? ((rawProgress % 1) + 1) % 1 : Math.min(1, rawProgress);
      const eased = anim.ease === 'ease' ? progress * progress * (3 - 2 * progress) : progress;
      paramValues = { ...paramValues, [anim.param]: anim.from + (anim.to - anim.from) * eased };
      if (!anim.loop && rawProgress >= 1) {
        paramValues = { ...paramValues, [anim.param]: anim.to };
        animPlaying = false;
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  $effect(() => {
    if (!zoomed) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') zoomed = false;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
</script>

{#snippet figure()}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <svg
    class="diagram-svg"
    viewBox={`0 0 ${W} ${H}`}
    role="img"
    aria-label={spec.title ?? '教学示意图'}
    use:diagramSvg={model}
  ></svg>
{/snippet}

<div
  class="diagram-block"
  class:is-compact={compact}
  class:is-zoomed={zoomed}
  aria-label={spec.title ? `交互图形：${spec.title}` : '交互图形'}
  use:diagramKeyboard
>
  <div class="diagram-head">
    {#if spec.title}<strong class="diagram-title">{spec.title}</strong>{:else}<span></span>{/if}
    <div class="diagram-zoom-buttons">
      {#if !zoomed}
        <button type="button" class="diagram-btn" onclick={() => (zoomed = true)}>放大</button>
      {/if}
      <button type="button" class="diagram-btn" onclick={exportSvg}>下载 SVG</button>
      <button type="button" class="diagram-btn" onclick={reset}>复位</button>
    </div>
  </div>

  {#if spec.predict}
    <p class="diagram-predict"><span>先想一想：</span>{spec.predict}</p>
  {/if}

  <figure class="diagram-figure">
    {@render figure()}
    {#if spec.caption}
      <figcaption class="diagram-caption">{text(spec.caption)}</figcaption>
    {/if}
  </figure>

  {#if needsControls}
    <div class="diagram-controls">
      {#if hasAnimation}
        <div class="diagram-anim">
          <button type="button" class="diagram-btn" aria-pressed={animPlaying} onclick={toggleAnim}>
            {animPlaying ? '暂停动态' : '播放动态'}
          </button>
          <button type="button" class="diagram-btn" onclick={replayAnim}>重播动态</button>
          <span class="diagram-anim-hint">{animHint}</span>
        </div>
      {/if}

      {#if spec.params.some((p) => p.interactive !== false)}
        <div class="diagram-params">
          {#each spec.params.filter((p) => p.interactive !== false) as param (param.id)}
            <label class="diagram-param">
              <span class="diagram-param-label">{param.label}</span>
              <input
                type="range"
                min={param.min}
                max={param.max}
                step={param.step ?? (param.max - param.min) / 100}
                value={paramValues[param.id] ?? param.value}
                aria-label={param.label}
                oninput={(event) => setParam(param.id, event.currentTarget.value)}
              />
              <span class="diagram-param-value">{formatDiagramNumber(paramValues[param.id] ?? param.value)}{param.unit ?? ''}</span>
            </label>
          {/each}
        </div>
      {/if}

      {#if hasSteps}
        <div class="diagram-steps">
          <button type="button" class="diagram-btn" disabled={overview || (!hasOverview && stepIndex <= 0)} onclick={() => goStep(stepPosition - 1)}>上一步</button>
          <button type="button" class="diagram-btn" aria-pressed={playing} onclick={togglePlay}>
            {playing ? '暂停' : '播放'}
          </button>
          <button type="button" class="diagram-btn" disabled={!overview && stepIndex >= spec.steps.length - 1} onclick={() => goStep(stepPosition + 1)}>下一步</button>
          <span class="diagram-step-count">{overview ? `全图 · 共 ${spec.steps.length} 步` : `第 ${stepIndex + 1}/${spec.steps.length} 步`}</span>
        </div>
        <p class="diagram-step-text" role="status">{overview ? '全图：先看完整关系，再点「下一步」分步演示' : spec.steps[stepIndex].label}</p>
        {#if !overview && spec.steps[stepIndex].detail}
          <details class="diagram-step-detail">
            <summary>步骤说明</summary>
            <p>{spec.steps[stepIndex].detail}</p>
          </details>
        {/if}
      {/if}

      {#if hasLabels}
        <div class="diagram-label-controls">
          <button type="button" class="diagram-btn" aria-pressed={!labelsHidden} onclick={toggleLabels}>
            {labelsHidden ? '揭晓标注' : '隐藏标注'}
          </button>
          {#if spec.type === 'plot'}
            <button type="button" class="diagram-btn" aria-pressed={showTicks} onclick={() => (showTicks = !showTicks)}>
              {showTicks ? '隐藏刻度' : '显示刻度'}
            </button>
          {/if}
          {#if model.totalCoreLabels > 6}
            <button type="button" class="diagram-btn" aria-pressed={showAllLabels} onclick={() => (showAllLabels = !showAllLabels)}>
              {showAllLabels ? '简洁标注' : `显示全部标注（+${model.totalCoreLabels - 6}）`}
            </button>
          {/if}
          <span class="diagram-hint-small">隐藏后先自己回忆，再点揭晓核对</span>
        </div>
      {/if}
    </div>
  {/if}

  {#if zoomed}
    <div
      class="diagram-zoom-layer"
      role="dialog"
      aria-modal="true"
      aria-label={spec.title ? `放大的图形：${spec.title}` : '放大的图形'}
      onclick={(event) => {
        if (event.target === event.currentTarget) zoomed = false;
      }}
      onkeydown={(event) => {
        if (event.key === 'Escape') zoomed = false;
      }}
      tabindex="-1"
    >
      <div class="diagram-zoom-card">
        <div class="diagram-head">
          <strong class="diagram-title">{spec.title ?? '图形'}</strong>
          <div class="diagram-zoom-buttons">
            <button type="button" class="diagram-btn" onclick={() => (zoomed = false)}>复位</button>
            <button type="button" class="diagram-btn" onclick={() => (zoomed = false)}>关闭</button>
          </div>
        </div>
        <figure class="diagram-figure is-zoom">
          {@render figure()}
        </figure>
        {#if hasSteps}
          <p class="diagram-step-text">{overview ? '全图：先看完整关系，再点「下一步」分步演示' : spec.steps[stepIndex].label}</p>
          <div class="diagram-steps">
            <button type="button" class="diagram-btn" disabled={overview || (!hasOverview && stepIndex <= 0)} onclick={() => goStep(stepPosition - 1)}>上一步</button>
            <button type="button" class="diagram-btn" aria-pressed={playing} onclick={togglePlay}>
              {playing ? '暂停' : '播放'}
            </button>
            <button type="button" class="diagram-btn" disabled={!overview && stepIndex >= spec.steps.length - 1} onclick={() => goStep(stepPosition + 1)}>下一步</button>
            <span class="diagram-step-count">{overview ? `全图 · 共 ${spec.steps.length} 步` : `第 ${stepIndex + 1}/${spec.steps.length} 步`}</span>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .diagram-block {
    position: relative;
    margin: 0.85em 0;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--surface);
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    overflow: visible;
    outline: none;
  }

  .diagram-block:focus-visible {
    border-color: var(--accent, #2f7d65);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent, #2f7d65) 18%, transparent);
  }

  .diagram-block.is-compact {
    padding: 8px;
  }

  .diagram-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }

  .diagram-title {
    font-size: 13px;
    font-weight: 650;
    color: var(--ink);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .diagram-zoom-buttons {
    display: inline-flex;
    gap: 4px;
    flex-shrink: 0;
  }

  .diagram-btn {
    border: 1px solid var(--rule);
    background: var(--paper, #f7f5ef);
    color: var(--ink-2);
    border-radius: 7px;
    padding: 3px 8px;
    font: inherit;
    font-size: 11.5px;
    line-height: 1.4;
    cursor: pointer;
    white-space: nowrap;
  }

  .diagram-btn:hover:not(:disabled) {
    background: var(--green-wash, #edf5f1);
    color: var(--green-800, #1e5c47);
  }

  .diagram-btn:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .diagram-btn[aria-pressed='true'] {
    border-color: color-mix(in srgb, var(--accent, #2f7d65) 40%, transparent);
    background: var(--green-wash, #edf5f1);
    color: var(--green-800, #1e5c47);
  }

  .diagram-predict {
    margin: 0;
    padding: 6px 9px;
    border-radius: 8px;
    background: var(--surface-subtle, #f6f4ee);
    color: var(--ink-2);
    font-size: 12px;
    line-height: 1.55;
  }

  .diagram-predict span {
    font-weight: 650;
    color: var(--ink);
  }

  .diagram-figure {
    margin: 0;
    min-width: 0;
    width: 100%;
  }

  .diagram-svg {
    display: block;
    width: 100%;
    height: auto;
    max-width: 100%;
    font-family: var(--sans, system-ui, sans-serif);
    overflow: hidden;
  }

  .diagram-caption {
    margin: 6px 4px 0;
    font-size: 12px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .diagram-svg :global(text) {
    user-select: none;
  }

  .diagram-svg :global(text.masked) {
    font-weight: 700;
    fill: var(--ink-3, #667085);
  }

  .diagram-controls {
    display: flex;
    flex-direction: column;
    gap: 7px;
    min-width: 0;
  }

  .diagram-params {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .diagram-anim {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }

  .diagram-anim-hint {
    font-size: 11px;
    color: var(--ink-3);
  }

  .diagram-param {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    font-size: 11.5px;
    color: var(--ink-2);
    min-width: 0;
  }

  .diagram-param-label {
    white-space: nowrap;
    font-weight: 550;
  }

  .diagram-param input[type='range'] {
    width: 100%;
    min-width: 0;
    accent-color: var(--accent, #2f7d65);
  }

  .diagram-param-value {
    min-width: 44px;
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
  }

  .diagram-steps {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }

  .diagram-step-count {
    margin-left: auto;
    font-size: 11px;
    color: var(--ink-3);
    white-space: nowrap;
  }

  .diagram-step-text {
    margin: 0;
    font-size: 12px;
    line-height: 1.55;
    color: var(--ink);
  }

  .diagram-step-detail {
    margin: 0;
    font-size: 11.5px;
    line-height: 1.55;
    color: var(--ink-3);
  }

  .diagram-step-detail summary {
    cursor: pointer;
    color: var(--ink-2);
    font-weight: 550;
  }

  .diagram-step-detail p {
    margin: 4px 0 0;
  }

  .diagram-label-controls {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 7px;
  }

  .diagram-hint-small {
    font-size: 11px;
    color: var(--ink-3);
  }

  .diagram-zoom-layer {
    position: fixed;
    inset: 0;
    z-index: 80;
    display: grid;
    place-items: center;
    padding: 20px;
    background: rgba(15, 23, 20, 0.42);
    backdrop-filter: blur(4px);
  }

  .diagram-zoom-card {
    width: min(94vw, 980px);
    max-height: 92vh;
    overflow: auto;
    border-radius: 18px;
    background: var(--card, #fff);
    border: 1px solid var(--rule);
    box-shadow: 0 24px 60px -20px rgba(0, 0, 0, 0.4);
    padding: 14px 16px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .diagram-figure.is-zoom .diagram-svg {
    max-height: 70vh;
    width: auto;
    max-width: 100%;
    margin: 0 auto;
  }

  @media (max-width: 520px) {
    .diagram-param {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .diagram-param-label {
      grid-column: 1 / -1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .diagram-block,
    .diagram-btn {
      transition: none;
    }
  }
</style>
