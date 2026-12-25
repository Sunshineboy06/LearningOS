// Safe, versioned declarative diagram specs for AI answers.
// The AI only writes a JSON `lo-diagram` fence. This module validates every allowed primitive,
// property, expression and numeric bound before the UI renders a local SVG. Nothing here
// executes scripts, uses eval/Function, accepts HTML/raw SVG or loads external resources.

import { parseLooseJson } from './loose-json';
import { DANGEROUS_KEY_RE, asPoint, fieldPair, pick, rangePair, toStringList } from './diagram-normalize';
import { EXPR_CONSTANTS, EXPR_FUNCTIONS, compileMathExpression, evaluateMathExpression } from './visual/expr';

export const DIAGRAM_FENCE = 'lo-diagram';
export const DIAGRAM_VERSION = 1;
export const DIAGRAM_MAX_CHARS = 18000;
export const DIAGRAM_MAX_ELEMENTS = 70;
export const DIAGRAM_MAX_PARAMS = 6;
export const DIAGRAM_MAX_STEPS = 40;
export const DIAGRAM_MAX_SEQ_ITEMS = 40;
export const DIAGRAM_MAX_REGION_POINTS = 200;
const MAX_JSON_DEPTH = 12;
const MAX_JSON_NODES = 3000;
const MAX_NUMBER = 1_000_000;
const MAX_STRING = 300;
const MAX_EXPR_LENGTH = 240;

export type NumExpr = number | string;
export type PointExpr = [NumExpr, NumExpr];

export type DiagramColor = 'accent' | 'blue' | 'green' | 'red' | 'orange' | 'purple' | 'gray';
export type DiagramDensity = 'clean' | 'detailed';
export type DiagramKind = 'function' | 'geometry' | 'region' | 'flow' | 'knowledge' | 'compare' | 'data' | 'vector';

export interface DiagramParam {
  id: string;
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  unit?: string;
  interactive?: boolean;
}

export interface DiagramView {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xLabel?: string;
  yLabel?: string;
  grid?: boolean;
  axes?: boolean;
  equalAspect?: boolean;
}

interface ElementBase {
  id?: string;
  label?: string;
  color?: DiagramColor;
}

export interface DiagramPointElement extends ElementBase {
  kind: 'point';
  x: NumExpr;
  y: NumExpr;
  hollow?: boolean;
}

export interface DiagramLineElement extends ElementBase {
  kind: 'line';
  from: PointExpr;
  to: PointExpr;
  dashed?: boolean;
  width?: number;
  arrow?: boolean | 'both';
}

export interface DiagramCurveElement extends ElementBase {
  kind: 'curve';
  /** y(x) for function curves; y(t) when exprX is set. */
  expr: string;
  /** x(t) for parametric curves; `from`/`to` then bound parameter t (default 0–1). */
  exprX?: string;
  from?: NumExpr;
  to?: NumExpr;
  dashed?: boolean;
  width?: number;
}

export interface DiagramRegionElement extends ElementBase {
  kind: 'region';
  points?: PointExpr[];
  between?: { top: string; bottom: string; from: NumExpr; to: NumExpr };
  betweenY?: { left: string; right: string; from: NumExpr; to: NumExpr };
  fill?: DiagramColor;
  opacity?: number;
}

export interface DiagramSectorElement extends ElementBase {
  kind: 'sector';
  cx: NumExpr;
  cy: NumExpr;
  r: NumExpr;
  innerR?: NumExpr;
  startAngle: NumExpr;
  endAngle: NumExpr;
  fill?: DiagramColor;
  opacity?: number;
}

export interface DiagramArcElement extends ElementBase {
  kind: 'arc';
  cx: NumExpr;
  cy: NumExpr;
  r: NumExpr;
  startAngle: NumExpr;
  endAngle: NumExpr;
  dashed?: boolean;
  width?: number;
}

export interface DiagramLabelElement extends ElementBase {
  kind: 'label';
  x: NumExpr;
  y: NumExpr;
  text: string;
  align?: 'left' | 'center' | 'right';
}

export interface DiagramSeqElement extends ElementBase {
  kind: 'seq';
  items: NumExpr[];
  x?: NumExpr;
  y?: NumExpr;
  cellWidth?: NumExpr;
  cellHeight?: NumExpr;
  lo?: NumExpr;
  hi?: NumExpr;
  mid?: NumExpr;
}

export interface DiagramNodeElement extends ElementBase {
  kind: 'node';
  id: string;
  x?: NumExpr;
  y?: NumExpr;
  label: string;
  shape?: 'circle' | 'box';
  /** Adaptive knowledge-map state; colors the node without changing data semantics. */
  state?: 'mastered' | 'learning' | 'weak';
  /** Explicit dependency layer (0 = foundation); omitted layers follow edge topology. */
  level?: number;
}

export interface DiagramEdgeElement extends ElementBase {
  kind: 'edge';
  from: string;
  to: string;
  directed?: boolean;
  dashed?: boolean;
}

export interface DiagramVectorElement extends ElementBase {
  kind: 'vector';
  from: PointExpr;
  to: PointExpr;
  showComponents?: boolean;
  dashed?: boolean;
  width?: number;
  opacity?: number;
}

export interface DiagramVectorFieldElement extends ElementBase {
  kind: 'vectorField';
  exprX: string;
  exprY: string;
  xFrom?: NumExpr;
  xTo?: NumExpr;
  yFrom?: NumExpr;
  yTo?: NumExpr;
  cols?: number;
  rows?: number;
  /** Rescale all arrows to the same length, showing direction only. */
  normalize?: boolean;
  /** Length multiplier (0.2–2). */
  scale?: number;
  opacity?: number;
}

export interface VectorFieldSample {
  x: number;
  y: number;
  dx: number;
  dy: number;
  magnitude: number;
}

/** Samples a validated 2D vector field on an inset regular grid. Shared by screen and static renderers. */
export function sampleDiagramVectorField(
  el: DiagramVectorFieldElement,
  ev: (expr: string | number | undefined, extra?: Record<string, number>) => number,
  defaults: { xMin: number; xMax: number; yMin: number; yMax: number }
): VectorFieldSample[] {
  const xFrom = el.xFrom === undefined ? defaults.xMin : ev(el.xFrom);
  const xTo = el.xTo === undefined ? defaults.xMax : ev(el.xTo);
  const yFrom = el.yFrom === undefined ? defaults.yMin : ev(el.yFrom);
  const yTo = el.yTo === undefined ? defaults.yMax : ev(el.yTo);
  if (![xFrom, xTo, yFrom, yTo].every(Number.isFinite) || xTo <= xFrom || yTo <= yFrom) return [];
  const cols = Math.max(3, Math.min(12, Math.round(el.cols ?? 7)));
  const rows = Math.max(3, Math.min(12, Math.round(el.rows ?? 7)));
  const samples: VectorFieldSample[] = [];
  for (let r = 0; r < rows; r++) {
    const y = yFrom + ((r + 0.5) / rows) * (yTo - yFrom);
    for (let c = 0; c < cols; c++) {
      const x = xFrom + ((c + 0.5) / cols) * (xTo - xFrom);
      const dx = ev(el.exprX, { x, y });
      const dy = ev(el.exprY, { x, y });
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) continue;
      samples.push({ x, y, dx, dy, magnitude: Math.hypot(dx, dy) });
    }
  }
  return samples;
}

export interface DiagramGraphNodeInput {
  id: string;
  level?: number;
}

/** Shortens an edge so its line and arrowhead stop at the node border instead of the node center. */
export function clipDiagramEdgeEndpoints(
  ax: number, ay: number, labelA: string, shapeA: 'circle' | 'box',
  bx: number, by: number, labelB: string, shapeB: 'circle' | 'box'
): { start: [number, number]; end: [number, number] } {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { start: [ax, ay], end: [bx, by] };
  const ux = dx / len;
  const uy = dy / len;
  const radiusFor = (label: string, shape: 'circle' | 'box', uX: number, uY: number) => {
    if (shape === 'circle') return 17;
    const halfW = Math.max(34, Math.min(160, Array.from(label).length * 11 + 14)) / 2;
    const tx = Math.abs(uX) > 1e-6 ? halfW / Math.abs(uX) : Infinity;
    const ty = Math.abs(uY) > 1e-6 ? 14 / Math.abs(uY) : Infinity;
    return Math.min(tx, ty);
  };
  const startInset = Math.min(len * 0.45, radiusFor(labelA, shapeA, ux, uy));
  const endInset = Math.min(len * 0.45, radiusFor(labelB, shapeB, ux, uy));
  return {
    start: [ax + ux * startInset, ay + uy * startInset],
    end: [bx - ux * endInset, by - uy * endInset]
  };
}

/** Layered Sugiyama-style dependency layout shared by interactive and static graph renderers. */
export function layoutDiagramGraph(
  nodes: DiagramGraphNodeInput[],
  edges: Array<{ from: string; to: string }>
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return positions;
  const ids = nodes.map((node) => node.id);
  const known = new Set(ids);
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  for (const id of ids) {
    outgoing.set(id, []);
    incoming.set(id, []);
    indegree.set(id, 0);
  }
  for (const edge of edges) {
    if (!known.has(edge.from) || !known.has(edge.to) || edge.from === edge.to) continue;
    outgoing.get(edge.from)!.push(edge.to);
    incoming.get(edge.to)!.push(edge.from);
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
  }

  // Topological longest-path layering for DAG edges, falling back safely on cycles.
  const depth = new Map<string, number>();
  const deg = new Map(indegree);
  const ready: string[] = ids.filter((id) => (deg.get(id) ?? 0) === 0);
  const topoOrder: string[] = [];
  for (const id of ready) depth.set(id, 0);
  while (ready.length > 0) {
    const cur = ready.shift()!;
    topoOrder.push(cur);
    const curDepth = depth.get(cur) ?? 0;
    for (const next of outgoing.get(cur) ?? []) {
      const candidate = Math.min(ids.length, curDepth + 1);
      if ((depth.get(next) ?? -1) < candidate) depth.set(next, candidate);
      const nextDeg = (deg.get(next) ?? 1) - 1;
      deg.set(next, nextDeg);
      if (nextDeg === 0) ready.push(next);
    }
  }
  // Assign any remaining cycle members via BFS from already-placed or unvisited seeds.
  if (topoOrder.length < ids.length) {
    const bfsQueue: string[] = [...topoOrder];
    for (const id of ids) {
      if (!depth.has(id)) {
        depth.set(id, 0);
        bfsQueue.push(id);
      }
      while (bfsQueue.length > 0) {
        const cur = bfsQueue.shift()!;
        const curDepth = depth.get(cur) ?? 0;
        for (const next of outgoing.get(cur) ?? []) {
          if (depth.has(next)) continue;
          depth.set(next, Math.min(ids.length, curDepth + 1));
          bfsQueue.push(next);
        }
      }
    }
  }

  const explicit = new Map<string, number>();
  for (const node of nodes) {
    if (node.level !== undefined && Number.isFinite(node.level)) {
      explicit.set(node.id, Math.max(0, Math.round(node.level)));
    }
  }
  const layers = new Map<number, string[]>();
  for (const id of ids) {
    const level = explicit.get(id) ?? depth.get(id) ?? 0;
    if (!layers.has(level)) layers.set(level, []);
    layers.get(level)!.push(id);
  }

  const orderedDepths = [...layers.keys()].sort((a, b) => a - b);
  // Two-pass barycenter ordering to reduce edge crossings between adjacent layers.
  const rankIndex = new Map<string, number>();
  const syncRanks = () => {
    for (const level of orderedDepths) {
      (layers.get(level) ?? []).forEach((id, idx) => rankIndex.set(id, idx));
    }
  };
  syncRanks();
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < orderedDepths.length; i++) {
      const layer = layers.get(orderedDepths[i]) ?? [];
      layer.sort((a, b) => {
        const parentsA = incoming.get(a) ?? [];
        const parentsB = incoming.get(b) ?? [];
        const scoreA = parentsA.length ? parentsA.reduce((s, p) => s + (rankIndex.get(p) ?? 0), 0) / parentsA.length : (rankIndex.get(a) ?? 0);
        const scoreB = parentsB.length ? parentsB.reduce((s, p) => s + (rankIndex.get(p) ?? 0), 0) / parentsB.length : (rankIndex.get(b) ?? 0);
        return scoreA - scoreB;
      });
      syncRanks();
    }
    for (let i = orderedDepths.length - 2; i >= 0; i--) {
      const layer = layers.get(orderedDepths[i]) ?? [];
      layer.sort((a, b) => {
        const kidsA = outgoing.get(a) ?? [];
        const kidsB = outgoing.get(b) ?? [];
        const scoreA = kidsA.length ? kidsA.reduce((s, c) => s + (rankIndex.get(c) ?? 0), 0) / kidsA.length : (rankIndex.get(a) ?? 0);
        const scoreB = kidsB.length ? kidsB.reduce((s, c) => s + (rankIndex.get(c) ?? 0), 0) / kidsB.length : (rankIndex.get(b) ?? 0);
        return scoreA - scoreB;
      });
      syncRanks();
    }
  }

  const maxDepth = Math.max(0, orderedDepths.length - 1);
  orderedDepths.forEach((level, row) => {
    const layer = layers.get(level) ?? [];
    const padX = layer.length >= 4 ? 7 : 12;
    const spanX = 100 - padX * 2;
    layer.forEach((id, col) => {
      const x = layer.length === 1 ? 50 : padX + ((col + 0.5) / layer.length) * spanX;
      const y = maxDepth === 0 ? 50 : 86 - (row / maxDepth) * 72;
      positions.set(id, { x, y });
    });
  });
  return positions;
}

export interface DiagramBarElement extends ElementBase {
  kind: 'bar';
  x: NumExpr;
  y: NumExpr;
  width: NumExpr;
  height: NumExpr;
  opacity?: number;
}

export interface DiagramMatrixElement extends ElementBase {
  kind: 'matrix';
  rows: Array<Array<number | string>>;
  x?: NumExpr;
  y?: NumExpr;
  cellWidth?: NumExpr;
  cellHeight?: NumExpr;
}

export interface DiagramTraceElement extends ElementBase {
  kind: 'trace';
  expr: string;
  at: NumExpr;
  from?: NumExpr;
  to?: NumExpr;
  tangent?: boolean;
  dashed?: boolean;
  width?: number;
}

export type DiagramElement =
  | DiagramPointElement
  | DiagramLineElement
  | DiagramCurveElement
  | DiagramRegionElement
  | DiagramSectorElement
  | DiagramArcElement
  | DiagramLabelElement
  | DiagramSeqElement
  | DiagramNodeElement
  | DiagramEdgeElement
  | DiagramVectorElement
  | DiagramVectorFieldElement
  | DiagramBarElement
  | DiagramMatrixElement
  | DiagramTraceElement;

export interface DiagramStep {
  label: string;
  detail?: string;
  show?: string[];
  hide?: string[];
  params?: Record<string, number>;
  hideLabels?: boolean;
  /** Transition/step duration in ms used by playback. */
  duration?: number;
  /** Start playing automatically when the diagram appears. */
  autoplay?: boolean;
}

export interface DiagramAnimation {
  param: string;
  from: number;
  to: number;
  duration: number;
  loop: boolean;
  autoplay: boolean;
  ease: 'linear' | 'ease';
}

export interface DiagramSpec {
  version: 1;
  type: 'plot' | 'graph';
  title?: string;
  /** One or two sentences telling the reader what to notice in this figure. */
  caption?: string;
  /** "clean" hides tick numbers and nonessential labels until the reader asks for them. */
  density?: DiagramDensity;
  view: DiagramView;
  params: DiagramParam[];
  elements: DiagramElement[];
  steps: DiagramStep[];
  /** Continuously sweeps one param (e.g. angle/time) so the diagram can animate. */
  animation?: DiagramAnimation;
  predict?: string;
  hideLabels?: boolean;
}

export type DiagramParseResult =
  | { ok: true; spec: DiagramSpec; warnings?: string[] }
  | { ok: false; error: string };

// ---------- Safe arithmetic expressions (delegated to shared visual/expr compiler) ----------

const CONSTANTS = EXPR_CONSTANTS;
const FUNCTIONS = EXPR_FUNCTIONS;

export const compileDiagramExpression = compileMathExpression;
export const evaluateDiagramExpression = evaluateMathExpression;

export function formatDiagramNumber(value: number): string {
  if (!Number.isFinite(value)) return '?';
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

/** Replaces `{expression}` placeholders in diagram labels using the same safe evaluator. */
export function interpolateDiagramText(template: string, evaluate: (expr: string) => number): string {
  return template.replace(/\{([^{}]*)\}/g, (_match, expr: string) => {
    try {
      return formatDiagramNumber(evaluate(expr.trim()));
    } catch {
      return '?';
    }
  });
}

// ---------- Strict spec validation ----------

class DiagramError extends Error {}

function fail(message: string): never {
  throw new DiagramError(message);
}

const COLOR_NAMES = new Set<DiagramColor>(['accent', 'blue', 'green', 'red', 'orange', 'purple', 'gray']);
const ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,23}$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

const HARMLESS_EXTRA_KEY_RE = /^(?:stroke|strokeWidth|strokeColor|strokeOpacity|lineWidth|lineCap|lineJoin|fontSize|fontWeight|fontFamily|textAnchor|dominantBaseline|fillOpacity|alpha|opacity|zIndex|arrowHead|arrowSize|headSize|labelOffset|labelPosition|labelColor|showLabel|showLabels|dash|dashArray|dashes|rotation|angle|bg|background|description|note|tooltip|class|className|size|resolution|segments)$/i;

function checkKeys(value: Record<string, unknown>, allowed: string[], where: string): void {
  for (const key of Object.keys(value)) {
    if (allowed.includes(key) || HARMLESS_EXTRA_KEY_RE.test(key)) continue;
    if (DANGEROUS_KEY_RE.test(key)) fail(`${where} 包含不允许的属性 ${key}`);
  }
}

function checkRawLimits(raw: string): unknown {
  if (raw.length > DIAGRAM_MAX_CHARS) fail('图形数据超过大小限制');
  let value: unknown;
  try {
    value = parseLooseJson(raw);
  } catch {
    fail('图形数据不是合法的 JSON');
  }
  let nodes = 0;
  const visit = (node: unknown, depth: number) => {
    if (++nodes > MAX_JSON_NODES) fail('图形数据过于复杂');
    if (depth > MAX_JSON_DEPTH) fail('图形数据嵌套过深');
    if (typeof node === 'string' && node.length > MAX_STRING * 10) fail('图形文字过长');
    if (Array.isArray(node)) node.forEach((item) => visit(item, depth + 1));
    else if (isPlainObject(node)) Object.values(node).forEach((item) => visit(item, depth + 1));
  };
  visit(value, 0);
  return value;
}

function readNum(value: unknown, where: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > MAX_NUMBER) fail(`${where} 必须是有限数值`);
  return value;
}

function readBool(value: unknown, where: string): boolean {
  if (value === true || value === 'true' || value === 1) return true;
  if (value === false || value === 'false' || value === 0) return false;
  fail(`${where} 必须是布尔值`);
}

function readDensity(value: unknown): DiagramDensity | undefined {
  if (value === undefined || value === null) return undefined;
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (normalized === 'detailed' || normalized === 'dense' || normalized === 'full' || normalized === 'verbose' || normalized === 'high') return 'detailed';
  return 'clean';
}

function readStr(value: unknown, where: string, max = MAX_STRING, required = false): string | undefined {
  if (value === undefined) {
    if (required) fail(`${where} 不能为空`);
    return undefined;
  }
  if (typeof value !== 'string') fail(`${where} 必须是文字`);
  if (value.length > max) fail(`${where} 过长`);
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) fail(`${where} 包含控制字符`);
  if (required && !value.trim()) fail(`${where} 不能为空`);
  return value;
}

const PALETTE_RGB: Record<DiagramColor, [number, number, number]> = {
  accent: [47, 125, 101], blue: [61, 127, 180], green: [47, 138, 107],
  red: [193, 88, 78], orange: [207, 138, 47], purple: [122, 91, 176], gray: [111, 123, 137]
};
function paletteFromHex(hex: string): DiagramColor | undefined {
  const match = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(hex.trim());
  if (!match) return undefined;
  const raw = match[1].length === 3 ? match[1].split('').map((c) => c + c).join('') : match[1];
  const n = Number.parseInt(raw, 16);
  const rgb: [number, number, number] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  let best: DiagramColor = 'accent';
  let bestDist = Infinity;
  for (const name of COLOR_NAMES) {
    const c = PALETTE_RGB[name];
    const dist = (c[0] - rgb[0]) ** 2 + (c[1] - rgb[1]) ** 2 + (c[2] - rgb[2]) ** 2;
    if (dist < bestDist) { bestDist = dist; best = name; }
  }
  return best;
}
function readColor(value: unknown, where: string): DiagramColor | undefined {
  if (value === undefined) return undefined;
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (COLOR_NAMES.has(normalized as DiagramColor)) return normalized as DiagramColor;
  const hex = paletteFromHex(normalized);
  if (hex) return hex;
  if (/url\s*\(|expression\s*\(|javascript:|data:|<|>/.test(normalized)) fail(`${where} 颜色不在允许列表`);
  return undefined;
}

// Models sometimes write `fill`/`stroke` on elements that only define `color` (or paste hex/none).
// Treat a valid palette name as a color alias and ignore other presentation-only values.
function readFillColor(value: unknown): DiagramColor | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  if (COLOR_NAMES.has(normalized as DiagramColor)) return normalized as DiagramColor;
  return paletteFromHex(normalized);
}

function readId(value: unknown, where: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !ID_RE.test(value)) fail(`${where} 标识无效`);
  return value;
}

function readNumberish(value: unknown, where: string): number {
  const num = readParamNum(value);
  if (num === undefined) fail(`${where} 必须是有限数值`);
  return num;
}

function clampStyleNum(value: unknown, min: number, max: number, integer = false): number | undefined {
  const num = readParamNum(value);
  if (num === undefined) return undefined;
  const bounded = Math.max(min, Math.min(max, num));
  return integer ? Math.round(bounded) : bounded;
}

function readWidth(value: unknown, where: string): number | undefined {
  if (value === undefined) return undefined;
  const num = clampStyleNum(value, 0.5, 6);
  if (num === undefined) fail(`${where} 超出范围`);
  return num;
}

function readOpacity(value: unknown, where: string): number | undefined {
  if (value === undefined) return undefined;
  const num = clampStyleNum(value, 0, 1);
  if (num === undefined) fail(`${where} 超出范围`);
  return num;
}

function stripEquationPrefix(expr: string, lhs: string): string {
  const trimmed = expr.trim();
  const match = new RegExp(`^(?:${lhs}|f\\s*\\(\\s*${lhs}\\s*\\))\\s*=\\s*`).exec(trimmed);
  return match ? trimmed.slice(match[0].length).trim() : trimmed;
}

function validateExpressionSyntax(expr: string, vars: Set<string>, where: string): void {
  try {
    compileDiagramExpression(expr, vars);
  } catch (error) {
    fail(`${where} 表达式无效：${error instanceof Error ? error.message : '语法错误'}`);
  }
}

function readExpr(value: unknown, vars: Set<string>, where: string): NumExpr {
  if (typeof value === 'number') return readNum(value, where);
  if (typeof value !== 'string') fail(`${where} 必须是数值或表达式`);
  const expr = value.trim();
  if (!expr || expr.length > MAX_EXPR_LENGTH) fail(`${where} 表达式无效`);
  validateExpressionSyntax(expr, vars, where);
  return expr;
}

function readTextTemplate(value: unknown, vars: Set<string>, where: string, required = false): string {
  const text = readStr(value, where, 240, required) ?? '';
  for (const match of text.matchAll(/\{([^{}]*)\}/g)) {
    const expr = match[1].trim();
    if (!expr) fail(`${where} 的插值表达式为空`);
    validateExpressionSyntax(expr, vars, where);
  }
  return text;
}

function readPoint(value: unknown, vars: Set<string>, where: string): PointExpr {
  if (isPlainObject(value) && value.x !== undefined && value.y !== undefined) {
    return [readExpr(value.x, vars, `${where}.x`), readExpr(value.y, vars, `${where}.y`)];
  }
  if (!Array.isArray(value) || value.length !== 2) fail(`${where} 必须是 [x, y]`);
  return [readExpr(value[0], vars, where), readExpr(value[1], vars, where)];
}

function looksLikePoint(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 2;
  return isPlainObject(value) && value.x !== undefined && value.y !== undefined;
}

function readBoundaryExpr(value: unknown, where: string, axis: 'x' | 'y'): string {
  let raw = value;
  if (isPlainObject(raw)) raw = raw.expr ?? raw[axis] ?? raw.value ?? raw.equation;
  if (typeof raw === 'number') {
    readNum(raw, where);
    return String(raw);
  }
  if (typeof raw !== 'string' || !raw.trim() || raw.length > MAX_EXPR_LENGTH) fail(`${where} 无效`);
  return stripEquationPrefix(raw.trim(), axis);
}

function sortBoundaryPair(
  first: string,
  second: string,
  from: NumExpr,
  to: NumExpr,
  paramDefaults: Record<string, number>,
  vars: Set<string>,
  axis: 'x' | 'y'
): [string, string] {
  try {
    const f = compileDiagramExpression(first, new Set([...vars, axis]));
    const g = compileDiagramExpression(second, new Set([...vars, axis]));
    const start = typeof from === 'number' ? from : evaluateDiagramExpression(String(from), paramDefaults);
    const end = typeof to === 'number' ? to : evaluateDiagramExpression(String(to), paramDefaults);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start === end) return [first, second];
    let firstLower = 0;
    let secondLower = 0;
    for (let i = 1; i < 9; i++) {
      const at = start + ((end - start) * i) / 10;
      const scope = { ...paramDefaults, [axis]: at };
      const a = f(scope);
      const b = g(scope);
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      if (a < b) firstLower++;
      else if (b < a) secondLower++;
    }
    if (firstLower === 0 && secondLower === 0) return [first, second];
    return firstLower >= secondLower ? [first, second] : [second, first];
  } catch {
    return [first, second];
  }
}

// A line/vector endpoint's y may be written as a function of x (e.g. a tangent line
// `f(a)+f'(a)*(x-a)`). Bind x to that endpoint's own x coordinate so the segment lands on the curve.
function readEndpoint(value: unknown, vars: Set<string>, where: string): PointExpr {
  let rawX: unknown;
  let rawY: unknown;
  if (isPlainObject(value) && value.x !== undefined && value.y !== undefined) {
    rawX = value.x;
    rawY = value.y;
  } else if (Array.isArray(value) && value.length === 2) {
    rawX = value[0];
    rawY = value[1];
  } else {
    fail(`${where} 必须是 [x, y]`);
  }
  const x = readExpr(rawX, vars, where);
  if (typeof rawY === 'string') {
    try {
      compileDiagramExpression(rawY, vars);
    } catch {
      try {
        compileDiagramExpression(rawY, new Set([...vars, 'x']));
        const xText = `(${x})`;
        const substituted = rawY.replace(/(^|[^A-Za-z0-9_])x(?=[^A-Za-z0-9_]|$)/g, `$1${xText}`);
        return [x, readExpr(substituted, vars, where)];
      } catch {
        // Fall through to the normal error below.
      }
    }
  }
  return [x, readExpr(rawY, vars, where)];
}

function readIdList(value: unknown, where: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > DIAGRAM_MAX_ELEMENTS) fail(`${where} 列表无效`);
  return value.map((item) => {
    if (typeof item !== 'string' || !ID_RE.test(item)) fail(`${where} 标识无效`);
    return item;
  });
}

function parseView(raw: unknown, type: 'plot' | 'graph'): DiagramView {
  const fallback = type === 'graph'
    ? { xMin: 0, xMax: 100, yMin: 0, yMax: 100 }
    : { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  if (!isPlainObject(raw)) return fallback;
  checkKeys(raw, ['xMin', 'xMax', 'yMin', 'yMax', 'xLabel', 'yLabel', 'grid', 'axes', 'equalAspect'], 'view');
  let xMin = raw.xMin === undefined ? (type === 'graph' ? 0 : -1) : readNumberish(raw.xMin, 'view.xMin');
  let xMax = raw.xMax === undefined ? (type === 'graph' ? 100 : 1) : readNumberish(raw.xMax, 'view.xMax');
  let yMin = raw.yMin === undefined ? (type === 'graph' ? 0 : -1) : readNumberish(raw.yMin, 'view.yMin');
  let yMax = raw.yMax === undefined ? (type === 'graph' ? 100 : 1) : readNumberish(raw.yMax, 'view.yMax');
  if (xMin > xMax) [xMin, xMax] = [xMax, xMin];
  if (yMin > yMax) [yMin, yMax] = [yMax, yMin];
  if (!(xMin < xMax) || !(yMin < yMax)) fail('view 范围无效');
  if (xMax - xMin > 100000 || yMax - yMin > 100000) fail('view 范围过大');
  const view: DiagramView = { xMin, xMax, yMin, yMax };
  const xLabel = readStr(raw.xLabel, 'view.xLabel', 60);
  const yLabel = readStr(raw.yLabel, 'view.yLabel', 60);
  if (xLabel !== undefined) view.xLabel = xLabel;
  if (yLabel !== undefined) view.yLabel = yLabel;
  if (raw.grid !== undefined) view.grid = readBool(raw.grid, 'view.grid');
  if (raw.axes !== undefined) view.axes = readBool(raw.axes, 'view.axes');
  if (raw.equalAspect !== undefined) view.equalAspect = readBool(raw.equalAspect, 'view.equalAspect');
  return view;
}

function readParamNum(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= MAX_NUMBER) return value;
  if (typeof value !== 'string') return undefined;
  const text = value.trim().replace(/π/g, 'pi').replace(/×/g, '*').replace(/÷/g, '/');
  if (!text || text.length > MAX_EXPR_LENGTH) return undefined;
  const direct = Number(text);
  if (Number.isFinite(direct) && Math.abs(direct) <= MAX_NUMBER) return direct;
  try {
    const evaluated = evaluateDiagramExpression(text, {});
    return Number.isFinite(evaluated) && Math.abs(evaluated) <= MAX_NUMBER ? evaluated : undefined;
  } catch {
    return undefined;
  }
}

function readParamRange(item: Record<string, unknown>, where: string): { min: number; max: number; value: number; } {
  const rawMin = readParamNum(item.min);
  const rawMax = readParamNum(item.max);
  const rawValue = readParamNum(item.value);
  if (rawMin === undefined && rawMax === undefined && rawValue === undefined) fail(`${where} 至少需要 min、max 或 value 数值`);
  let value = rawValue ?? (rawMin !== undefined && rawMax !== undefined ? (rawMin + rawMax) / 2 : rawMin ?? rawMax ?? 0);
  let min = rawMin;
  let max = rawMax;
  if (min === undefined) min = max !== undefined ? Math.min(0, value, max - 1) : Math.min(0, value);
  if (max === undefined) max = Math.max(value, min + Math.max(1, (value - min) * 2));
  if (min > max) [min, max] = [max, min];
  if (!(min < max)) max = min + 1;
  value = Math.min(max, Math.max(min, value));
  return { min, max, value };
}

function parseParams(raw: unknown): DiagramParam[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return [];
  if (raw.length > DIAGRAM_MAX_PARAMS) fail('params 数量超出限制');
  const params: DiagramParam[] = [];
  const ids = new Set<string>();
  raw.forEach((item, index) => {
    try {
      const where = `params[${index}]`;
      if (!isPlainObject(item)) return;
      checkKeys(item, ['id', 'label', 'min', 'max', 'step', 'value', 'unit', 'interactive'], where);
      if (typeof item.id !== 'string' || !ID_RE.test(item.id)) return;
      if (Object.hasOwn(CONSTANTS, item.id) || Object.hasOwn(FUNCTIONS, item.id)) return;
      if (ids.has(item.id)) return;
      const { min, max, value } = readParamRange(item, where);
      const parsedStep = item.step === undefined ? undefined : readParamNum(item.step);
      const step = parsedStep !== undefined && parsedStep > 0 ? parsedStep : undefined;
      ids.add(item.id);
      const param: DiagramParam = {
        id: item.id,
        label: readStr(item.label, `${where}.label`, 60) ?? item.id,
        min,
        max,
        value
      };
      if (step !== undefined) param.step = step;
      const unit = readStr(item.unit, `${where}.unit`, 16);
      if (unit !== undefined) param.unit = unit;
      if (item.interactive !== undefined) param.interactive = readBool(item.interactive, `${where}.interactive`);
      params.push(param);
    } catch (error) {
      if (!(error instanceof DiagramError)) throw error;
    }
  });
  return params;
}

const TYPE_ALIASES: Record<string, string> = {
  plot: 'plot', diagram: 'plot', chart: 'plot', function: 'plot', '2d': 'plot', '2dplot': 'plot',
  cartesian: 'plot', coordinate: 'plot', curve: 'plot', graph: 'graph', network: 'graph',
  flowchart: 'graph', flow: 'graph', mindmap: 'graph', knowledge: 'graph', tree: 'graph',
  conceptmap: 'graph', relation: 'graph', relations: 'graph'
};
const KIND_ALIASES: Record<string, string> = {
  point: 'point', dot: 'point', marker: 'point', vertex: 'point', node: 'node', edge: 'edge', link: 'edge',
  line: 'line', segment: 'line', linesegment: 'line', straightline: 'line', ray: 'line',
  arrow: 'arrow', vectorarrow: 'arrow', directedline: 'arrow',
  vector: 'vector', vec: 'vector', arrowvector: 'vector',
  curve: 'curve', function: 'curve', func: 'curve', functioncurve: 'curve', plot: 'curve',
  region: 'region', area: 'region', polygon: 'region', triangle: 'region', quadrilateral: 'region',
  shadedregion: 'region', fillbetween: 'region',
  sector: 'sector', pie: 'sector', pieslice: 'sector', wedge: 'sector',
  arc: 'arc', circulararc: 'arc', circle: 'arc', ellipse: 'arc',
  label: 'label', text: 'label', annotation: 'label', note: 'label', caption: 'label',
  seq: 'seq', sequence: 'seq', array: 'seq', cells: 'seq',
  vectorfield: 'vectorField', field: 'vectorField', quiver: 'vectorField', directionfield: 'vectorField',
  bar: 'bar', column: 'bar', columnbar: 'bar',
  matrix: 'matrix', grid: 'matrix', table: 'matrix',
  trace: 'trace', movingpoint: 'trace', probe: 'trace'
};
const STATE_ALIASES: Record<string, string> = {
  mastered: 'mastered', learning: 'learning', weak: 'weak',
  已掌握: 'mastered', 掌握: 'mastered', 学习中: 'learning', 薄弱: 'weak', 未掌握: 'weak'
};

function canonicalKind(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const key = raw.trim().replace(/[\s_-]/g, '').toLowerCase();
  return KIND_ALIASES[key] ?? raw.trim();
}

function applyPointFields(out: Record<string, unknown>, value: unknown): void {
  const point = asPoint(value);
  if (Array.isArray(point)) {
    if (out.x === undefined) out.x = point[0];
    if (out.y === undefined) out.y = point[1];
    return;
  }
  if (isPlainObject(point)) {
    if (out.x === undefined) out.x = pick(point, ['x', 'cx']);
    if (out.y === undefined) out.y = pick(point, ['y', 'cy']);
  }
}

function normalizeViewInput(raw: unknown): unknown {
  if (raw === undefined) return undefined;
  if (Array.isArray(raw) && raw.length >= 4) return { xMin: raw[0], xMax: raw[1], yMin: raw[2], yMax: raw[3] };
  if (!isPlainObject(raw)) return raw;
  const out: Record<string, unknown> = { ...raw };
  const xRange = rangePair(pick(raw, ['xRange', 'rangeX', 'xBounds']));
  const yRange = rangePair(pick(raw, ['yRange', 'rangeY', 'yBounds']));
  if (out.xMin === undefined) out.xMin = pick(raw, ['xMin', 'xmin', 'minX', 'xFrom', 'left']) ?? xRange?.[0];
  if (out.xMax === undefined) out.xMax = pick(raw, ['xMax', 'xmax', 'maxX', 'xTo', 'right']) ?? xRange?.[1];
  if (out.yMin === undefined) out.yMin = pick(raw, ['yMin', 'ymin', 'minY', 'yFrom', 'bottom']) ?? yRange?.[0];
  if (out.yMax === undefined) out.yMax = pick(raw, ['yMax', 'ymax', 'maxY', 'yTo', 'top']) ?? yRange?.[1];
  if (out.xLabel === undefined) out.xLabel = pick(raw, ['xLabel', 'xlabel', 'xAxis', 'xAxisLabel', 'xTitle']);
  if (out.yLabel === undefined) out.yLabel = pick(raw, ['yLabel', 'ylabel', 'yAxis', 'yAxisLabel', 'yTitle']);
  if (out.grid === undefined) out.grid = pick(raw, ['grid', 'showGrid', 'withGrid']);
  if (out.axes === undefined) out.axes = pick(raw, ['axes', 'showAxes', 'withAxes']);
  const aspect = pick(raw, ['equalAspect', 'aspect', 'preserveAspect', 'equal']);
  if (typeof aspect === 'string') {
    const normalized = aspect.trim().toLowerCase();
    if (normalized === 'equal' || normalized === '1:1' || normalized === 'true' || normalized === 'yes') out.equalAspect = true;
    else if (normalized === 'false' || normalized === 'no' || normalized === 'auto') out.equalAspect = false;
    else if (out.equalAspect === undefined) out.equalAspect = aspect;
  } else if (out.equalAspect === undefined) {
    out.equalAspect = aspect;
  }
  return out;
}

function normalizeParamInput(item: unknown, index: number): unknown {
  if (!isPlainObject(item)) return item;
  const out: Record<string, unknown> = { ...item };
  if (out.id === undefined) out.id = pick(item, ['name', 'key', 'symbol', 'param']);
  if (typeof out.id === 'string' && !ID_RE.test(out.id.trim())) {
    const ascii = out.id.trim().replace(/[^A-Za-z0-9_-]/g, '_');
    if (ascii && ID_RE.test(ascii)) out.id = ascii;
  }
  if (out.id === undefined) out.id = `p${index + 1}`;
  const range = rangePair(pick(item, ['range', 'bounds', 'interval', 'limits']));
  if (out.min === undefined) out.min = pick(item, ['minimum', 'lo', 'lower', 'from']) ?? range?.[0];
  if (out.max === undefined) out.max = pick(item, ['maximum', 'hi', 'upper', 'to']) ?? range?.[1];
  if (out.value === undefined) out.value = pick(item, ['default', 'initial', 'init', 'val', 'start']);
  if (out.step === undefined) out.step = pick(item, ['stepSize', 'increment']);
  if (out.label === undefined) out.label = pick(item, ['title', 'text', 'name', 'description']);
  return out;
}

function normalizeStepInput(item: unknown): unknown {
  if (typeof item === 'string') return { label: item };
  if (!isPlainObject(item)) return item;
  const out: Record<string, unknown> = { ...item };
  if (out.label === undefined) out.label = pick(item, ['title', 'name', 'text', 'caption']);
  if (out.detail === undefined) out.detail = pick(item, ['description', 'desc', 'note', 'explanation']);
  if (out.show === undefined) out.show = pick(item, ['visible', 'visibleIds', 'showIds', 'reveal']);
  if (out.hide === undefined) out.hide = pick(item, ['hidden', 'hiddenIds', 'hideIds']);
  out.show = toStringList(out.show);
  out.hide = toStringList(out.hide);
  if (out.hideLabels === undefined && item.showLabels !== undefined) {
    out.hideLabels = item.showLabels === false || item.showLabels === 'false' ? true : item.showLabels === true || item.showLabels === 'true' ? false : undefined;
  }
  return out;
}

function normalizeElementInput(raw: unknown, index: number): unknown {
  if (!isPlainObject(raw)) return raw;
  const out: Record<string, unknown> = { ...raw };
  const kind = canonicalKind(raw.kind);
  if (kind !== undefined) out.kind = kind;
  if (kind === undefined) return out;
  if (out.id === undefined) {
    const candidate = pick(raw, ['key', 'nodeId', 'uid']);
    if (typeof candidate === 'string' && ID_RE.test(candidate.trim())) out.id = candidate.trim();
  }
  if (out.color === undefined) {
    const alias = pick(raw, ['fillColor', 'strokeColor', 'colour']);
    if (alias !== undefined) out.color = alias;
  }
  if (out.dashed === undefined && (raw.dash !== undefined || raw.dashArray !== undefined || raw.dashes !== undefined)) out.dashed = true;
  if (out.width === undefined && ['line', 'arrow', 'vector', 'curve', 'arc', 'trace'].includes(kind)) {
    const width = pick(raw, ['strokeWidth', 'lineWidth', 'thickness']);
    if (width !== undefined) out.width = width;
  }
  if (out.opacity === undefined) {
    const opacity = pick(raw, ['fillOpacity', 'alpha']);
    if (opacity !== undefined) out.opacity = opacity;
  }

  if (kind === 'node') {
    if (out.label === undefined) out.label = pick(raw, ['name', 'text', 'title', 'content']);
    applyPointFields(out, pick(raw, ['at', 'pos', 'position', 'point', 'center']));
    if (out.shape === undefined) {
      const shape = pick(raw, ['shape', 'type']);
      if (typeof shape === 'string') {
        const s = shape.trim().toLowerCase();
        if (s === 'rect' || s === 'rectangle' || s === 'square') out.shape = 'box';
        else if (s === 'ellipse' || s === 'oval' || s === 'round') out.shape = 'circle';
      }
    }
    if (out.state === undefined) {
      const state = pick(raw, ['state', 'status']);
      if (typeof state === 'string') {
        const mapped = STATE_ALIASES[state.trim().toLowerCase()] ?? STATE_ALIASES[state.trim()];
        if (mapped) out.state = mapped;
      }
    }
    return out;
  }
  if (kind === 'edge') {
    if (out.from === undefined) out.from = pick(raw, ['source', 'start', 'fromId', 'fromNode', 'u']);
    if (out.to === undefined) out.to = pick(raw, ['target', 'end', 'toId', 'toNode', 'v']);
    if (out.label === undefined) out.label = pick(raw, ['text', 'name', 'title']);
    if (out.directed === undefined) {
      const direction = pick(raw, ['direction', 'arrow', 'arrows']);
      if (direction === false || direction === 'none' || direction === 'undirected' || direction === 'false') out.directed = false;
      else if (direction !== undefined) out.directed = true;
    }
    return out;
  }
  if (kind === 'line' || kind === 'arrow' || kind === 'vector') {
    if (out.from === undefined) out.from = asPoint(pick(raw, ['start', 'fromPoint', 'fromPos', 'startPoint', 'p1', 'a', 'begin', 'origin']));
    if (out.to === undefined) out.to = asPoint(pick(raw, ['end', 'toPoint', 'toPos', 'endPoint', 'p2', 'b', 'finish']));
    if (out.from === undefined && raw.x1 !== undefined && raw.y1 !== undefined) out.from = [raw.x1, raw.y1];
    if (out.to === undefined && raw.x2 !== undefined && raw.y2 !== undefined) out.to = [raw.x2, raw.y2];
    if (kind === 'vector' && out.from === undefined && out.to === undefined && (raw.dx !== undefined || raw.dy !== undefined)) {
      const ox = pick(raw, ['x', 'x0']) ?? 0;
      const oy = pick(raw, ['y', 'y0']) ?? 0;
      out.from = [ox, oy];
      out.to = [`(${String(ox)})+(${String(raw.dx ?? 0)})`, `(${String(oy)})+(${String(raw.dy ?? 0)})`];
    }
    if (out.label === undefined) out.label = pick(raw, ['text', 'name']);
    return out;
  }
  if (kind === 'point') {
    applyPointFields(out, pick(raw, ['at', 'pos', 'position', 'center', 'point', 'p', 'coords']));
    if (out.label === undefined) out.label = pick(raw, ['text', 'name']);
    return out;
  }
  if (kind === 'label') {
    if (out.text === undefined) out.text = pick(raw, ['content', 'value', 'message', 'caption', 'title', 'label']);
    applyPointFields(out, pick(raw, ['at', 'pos', 'position', 'point', 'center']));
    if (out.align === undefined) out.align = pick(raw, ['anchor', 'textAnchor', 'textAlign', 'align']);
    return out;
  }
  if (kind === 'curve' || kind === 'trace') {
    let expr: unknown = pick(raw, ['expr', 'expression', 'formula', 'func', 'function', 'f', 'y']);
    if (kind === 'curve' && expr === undefined) {
      const x = pick(raw, ['xExpr', 'exprX']);
      const y = pick(raw, ['yExpr', 'exprY']);
      if (x !== undefined || y !== undefined) expr = { x, y };
    }
    if (Array.isArray(expr)) {
      if (expr.length >= 2) expr = { x: expr[0], y: expr[1] };
      else if (expr.length === 1) expr = expr[0];
    }
    if (typeof expr === 'string' && /^[\[(]/.test(expr.trim())) {
      const pair = fieldPair(expr);
      if (pair) expr = { x: pair[0], y: pair[1] };
    }
    if (isPlainObject(expr)) {
      const single = pick(expr, ['expr', 'expression', 'formula', 'value']);
      if (typeof single === 'string' && pick(expr, ['x', 'y', 'fx', 'fy', 'xExpr', 'yExpr']) === undefined) {
        expr = single;
      } else {
        const x = pick(expr, ['x', 'exprX', 'fx', 'xExpr', 'x(t)', 'xt', 'xT']);
        const y = pick(expr, ['y', 'exprY', 'fy', 'yExpr', 'y(t)', 'yt', 'yT']);
        if (kind === 'trace') expr = y ?? x ?? single;
        else if (x !== undefined && y !== undefined) expr = { x, y };
      }
    }
    if (expr !== undefined) out.expr = expr;
    if (kind === 'curve') {
      const pair = rangePair(pick(raw, ['range', 'domain', 'interval', 'xRange', 'inputRange', 'tRange']));
      if (out.from === undefined) out.from = pick(raw, ['xFrom', 'xMin', 'xmin', 'tFrom', 'tMin', 'start', 'startX']) ?? pair?.[0];
      if (out.to === undefined) out.to = pick(raw, ['xTo', 'xMax', 'xmax', 'tTo', 'tMax', 'end', 'endX']) ?? pair?.[1];
    } else {
      const pair = rangePair(pick(raw, ['range', 'domain', 'interval', 'xRange', 'tRange']));
      if (out.from === undefined) out.from = pick(raw, ['xFrom', 'xMin', 'xmin', 'tFrom', 'tMin', 'start', 'startX']) ?? pair?.[0];
      if (out.to === undefined) out.to = pick(raw, ['xTo', 'xMax', 'xmax', 'tTo', 'tMax', 'end', 'endX']) ?? pair?.[1];
      if (out.at === undefined) {
        let at = pick(raw, ['x0', 't0', 't', 'point', 'value', 'position']);
        if (Array.isArray(at)) at = at[0];
        else if (isPlainObject(at)) at = pick(at, ['x', 'value', 't', 't0']);
        if (at !== undefined) out.at = at;
      }
    }
    return out;
  }
  if (kind === 'sector' || kind === 'arc') {
    const rawKind = typeof raw.kind === 'string' ? raw.kind.trim().toLowerCase() : '';
    const center = asPoint(pick(raw, ['center', 'origin', 'at', 'pos', 'position']));
    if (Array.isArray(center)) {
      if (out.cx === undefined) out.cx = center[0];
      if (out.cy === undefined) out.cy = center[1];
    } else if (isPlainObject(center)) {
      if (out.cx === undefined) out.cx = pick(center, ['x', 'cx']);
      if (out.cy === undefined) out.cy = pick(center, ['y', 'cy']);
    }
    if (out.cx === undefined) out.cx = 0;
    if (out.cy === undefined) out.cy = 0;
    if (out.r === undefined) out.r = pick(raw, ['radius', 'outerRadius', 'outerR', 'R']);
    if (rawKind === 'ellipse' && out.r === undefined) out.r = pick(raw, ['rx', 'radiusX', 'a']) ?? pick(raw, ['ry', 'radiusY', 'b']);
    if (out.innerR === undefined) out.innerR = pick(raw, ['innerRadius', 'rInner', 'holeRadius']);
    if (out.startAngle === undefined) out.startAngle = pick(raw, ['start', 'from', 'angleFrom', 'theta0', 'thetaStart', 'begin']);
    if (out.endAngle === undefined) out.endAngle = pick(raw, ['end', 'to', 'angleTo', 'theta1', 'thetaEnd', 'sweep', 'angle', 'finish']);
    if ((rawKind === 'circle' || rawKind === 'ellipse') && out.startAngle === undefined && out.endAngle === undefined) {
      out.startAngle = 0;
      out.endAngle = 360;
      if (raw.fill !== undefined && raw.fill !== null && String(raw.fill).toLowerCase() !== 'none' && raw.stroke === undefined) {
        out.kind = 'sector';
        out.fill = raw.fill;
      }
    }
    if (out.startAngle === undefined && out.endAngle !== undefined && raw.angle !== undefined) out.startAngle = 0;
    return out;
  }
  if (kind === 'region') {
    if (out.between === undefined) out.between = pick(raw, ['areaBetween', 'fillBetween', 'bounds', 'regionBetween']);
    if (out.betweenY === undefined) out.betweenY = pick(raw, ['yBetween', 'horizontalBetween', 'betweenX']);
    if (out.top === undefined) out.top = pick(raw, ['upper', 'yTop', 'topExpr', 'upperExpr', 'upperBound']);
    if (out.bottom === undefined) out.bottom = pick(raw, ['lower', 'yBottom', 'bottomExpr', 'lowerExpr', 'lowerBound']);
    if (out.left === undefined) out.left = pick(raw, ['xLeft', 'leftExpr', 'xStart', 'xStartBound']);
    if (out.right === undefined) out.right = pick(raw, ['xRight', 'rightExpr', 'xEnd', 'xEndBound']);
    if (out.xFrom === undefined) out.xFrom = pick(raw, ['xMin', 'xmin', 'fromX']);
    if (out.xTo === undefined) out.xTo = pick(raw, ['xMax', 'xmax', 'toX']);
    if (out.yFrom === undefined) out.yFrom = pick(raw, ['yMin', 'ymin', 'fromY']);
    if (out.yTo === undefined) out.yTo = pick(raw, ['yMax', 'ymax', 'toY']);
    if (isPlainObject(out.between)) {
      const b: Record<string, unknown> = { ...out.between };
      if (b.top === undefined) b.top = pick(b, ['upper', 'yTop', 'topExpr', 'upperExpr', 'upperBound']);
      if (b.bottom === undefined) b.bottom = pick(b, ['lower', 'yBottom', 'bottomExpr', 'lowerExpr', 'lowerBound']);
      if (b.from === undefined) b.from = pick(b, ['xFrom', 'xMin', 'xmin']);
      if (b.to === undefined) b.to = pick(b, ['xTo', 'xMax', 'xmax']);
      out.between = b;
    }
    if (isPlainObject(out.betweenY)) {
      const b: Record<string, unknown> = { ...out.betweenY };
      if (b.left === undefined) b.left = pick(b, ['xLeft', 'leftExpr', 'xStartBound']);
      if (b.right === undefined) b.right = pick(b, ['xRight', 'rightExpr', 'xEndBound']);
      if (b.from === undefined) b.from = pick(b, ['yFrom', 'yMin', 'ymin']);
      if (b.to === undefined) b.to = pick(b, ['yTo', 'yMax', 'ymax']);
      out.betweenY = b;
    }
    if (Array.isArray(out.points)) out.points = out.points.map((point) => asPoint(point));
    return out;
  }
  if (kind === 'vectorField') {
    let expr: unknown = pick(raw, ['expr', 'field', 'formula', 'expression', 'vector']);
    if (expr === undefined) {
      const x = pick(raw, ['exprX', 'fx', 'u', 'P', 'componentX']);
      const y = pick(raw, ['exprY', 'fy', 'v', 'Q', 'componentY']);
      if (x !== undefined || y !== undefined) expr = { x, y };
    }
    if (typeof expr === 'string') {
      const pair = fieldPair(expr);
      if (pair) expr = { x: pair[0], y: pair[1] };
    }
    if (Array.isArray(expr) && expr.length >= 2) expr = { x: expr[0], y: expr[1] };
    if (isPlainObject(expr)) {
      const x = pick(expr, ['x', 'exprX', 'fx', 'u', 'P', 'componentX']);
      const y = pick(expr, ['y', 'exprY', 'fy', 'v', 'Q', 'componentY']);
      if (x !== undefined || y !== undefined) out.expr = { x: x ?? 0, y: y ?? 0 };
    } else if (expr !== undefined) {
      out.expr = expr;
    }
    if (out.exprX === undefined) out.exprX = pick(raw, ['fx', 'u', 'P', 'componentX']);
    if (out.exprY === undefined) out.exprY = pick(raw, ['fy', 'v', 'Q', 'componentY']);
    const xRange = rangePair(pick(raw, ['xRange', 'rangeX', 'xBounds']));
    const yRange = rangePair(pick(raw, ['yRange', 'rangeY', 'yBounds']));
    const bothRange = rangePair(pick(raw, ['range', 'domain']));
    if (out.xFrom === undefined) out.xFrom = pick(raw, ['xMin', 'xmin', 'fromX']) ?? xRange?.[0] ?? bothRange?.[0];
    if (out.xTo === undefined) out.xTo = pick(raw, ['xMax', 'xmax', 'toX']) ?? xRange?.[1] ?? bothRange?.[1];
    if (out.yFrom === undefined) out.yFrom = pick(raw, ['yMin', 'ymin', 'fromY']) ?? yRange?.[0] ?? bothRange?.[0];
    if (out.yTo === undefined) out.yTo = pick(raw, ['yMax', 'ymax', 'toY']) ?? yRange?.[1] ?? bothRange?.[1];
    if (out.cols === undefined) out.cols = pick(raw, ['nx', 'columns', 'gridX', 'n']);
    if (out.rows === undefined) out.rows = pick(raw, ['ny', 'rowsCount', 'gridY', 'm']);
    return out;
  }
  if (kind === 'seq') {
    if (out.items === undefined) out.items = pick(raw, ['values', 'cells', 'sequence', 'data', 'numbers']);
    if (out.lo === undefined) out.lo = pick(raw, ['low', 'min', 'minimum']);
    if (out.hi === undefined) out.hi = pick(raw, ['high', 'max', 'maximum']);
    if (out.mid === undefined) out.mid = pick(raw, ['middle', 'midpoint', 'target']);
    if (out.cellWidth === undefined) out.cellWidth = pick(raw, ['width', 'cellW']);
    if (out.cellHeight === undefined) out.cellHeight = pick(raw, ['height', 'cellH']);
    return out;
  }
  if (kind === 'bar') {
    if (out.x === undefined) out.x = pick(raw, ['x0', 'left']);
    if (out.y === undefined) out.y = pick(raw, ['y0', 'base', 'bottom']);
    if (out.width === undefined) out.width = pick(raw, ['w']);
    if (out.height === undefined) out.height = pick(raw, ['h', 'value']);
    return out;
  }
  if (kind === 'matrix') {
    if (out.rows === undefined) out.rows = pick(raw, ['values', 'cells', 'data', 'matrix']);
    if (Array.isArray(out.rows) && out.rows.length > 0 && !Array.isArray(out.rows[0])) out.rows = [out.rows];
    return out;
  }
  return out;
}

function graphRecordList(value: unknown, kind: 'node' | 'edge'): Record<string, unknown>[] {
  if (Array.isArray(value)) {
    return value.map((item, index) => {
      if (isPlainObject(item)) return { ...item, kind: item.kind ?? kind };
      if (typeof item === 'string') {
        const id = ID_RE.test(item) ? item : `n${index + 1}`;
        return kind === 'node' ? { id, label: item, kind } : { from: item, to: '', kind };
      }
      if (Array.isArray(item) && item.length >= 2) {
        return kind === 'edge' ? { from: item[0], to: item[1], kind } : { id: `n${index + 1}`, label: item[0], kind };
      }
      return { kind };
    });
  }
  if (isPlainObject(value)) {
    return Object.entries(value).map(([key, val]) => {
      if (isPlainObject(val)) return { id: val.id ?? key, ...val, kind: val.kind ?? kind };
      if (typeof val === 'string') return { id: key, label: val, kind };
      return { id: key, kind };
    });
  }
  return [];
}

function normalizeDiagramRoot(input: unknown): unknown {
  if (Array.isArray(input)) input = { elements: input };
  if (!isPlainObject(input)) return input;
  let root: Record<string, unknown> = { ...input };
  if (root.elements === undefined) {
    const inner = isPlainObject(root.diagram) ? root.diagram : isPlainObject(root.spec) ? root.spec : undefined;
    if (inner) root = { ...root, ...inner };
  }
  let elementsRaw: unknown = root.elements;
  if (elementsRaw === undefined && (root.nodes !== undefined || root.edges !== undefined)) {
    const nodes = graphRecordList(root.nodes, 'node');
    const edges = graphRecordList(root.edges, 'edge');
    elementsRaw = [...nodes, ...edges];
  }
  if (elementsRaw === undefined) elementsRaw = pick(root, ['items', 'shapes', 'primitives', 'objects', 'children', 'data']);
  if (isPlainObject(elementsRaw) && typeof elementsRaw.kind === 'string') elementsRaw = [elementsRaw];
  else if (isPlainObject(elementsRaw)) {
    elementsRaw = Object.entries(elementsRaw).map(([key, val]) => isPlainObject(val) ? { id: val.id ?? key, ...val } : val);
  }
  if (Array.isArray(elementsRaw)) {
    elementsRaw = elementsRaw.map((item, index) => normalizeElementInput(item, index));
  }
  if (elementsRaw !== undefined) root.elements = elementsRaw;

  const kinds = Array.isArray(root.elements)
    ? root.elements.map((el) => (isPlainObject(el) ? el.kind : undefined)).filter((k): k is string => typeof k === 'string')
    : [];
  const rawElements = Array.isArray(root.elements) ? root.elements : [];
  const graphish = rawElements.some((el) => {
    if (!isPlainObject(el) || el.kind !== undefined) return false;
    const hasFrom = pick(el, ['from', 'source', 'start', 'u']) !== undefined;
    const hasTo = pick(el, ['to', 'target', 'end', 'v']) !== undefined;
    if (hasFrom && hasTo) return true;
    return pick(el, ['id', 'key', 'name']) !== undefined && pick(el, ['label', 'name', 'text']) !== undefined
      && el.x === undefined && el.y === undefined && el.at === undefined && el.pos === undefined;
  });
  const hasGraphKind = kinds.some((k) => k === 'node' || k === 'edge');
  const hasPlotKind = kinds.some((k) => k !== 'node' && k !== 'edge');
  const rawType = typeof root.type === 'string' ? root.type.trim().toLowerCase().replace(/[\s_-]/g, '') : '';
  let type = rawType ? (TYPE_ALIASES[rawType] ?? rawType) : (hasGraphKind || graphish ? 'graph' : 'plot');
  if (type === 'graph' && hasPlotKind && !hasGraphKind) type = 'plot';
  if (type === 'plot' && hasGraphKind && !hasPlotKind) type = 'graph';
  if (type !== 'plot' && type !== 'graph') type = hasGraphKind || graphish ? 'graph' : 'plot';
  root.type = type;

  if (type === 'graph' && Array.isArray(root.elements)) {
    root.elements = root.elements.map((el, index) => {
      if (!isPlainObject(el) || typeof el.kind === 'string') return el;
      const hasFrom = pick(el, ['from', 'source', 'start', 'u']) !== undefined;
      const hasTo = pick(el, ['to', 'target', 'end', 'v']) !== undefined;
      return normalizeElementInput({ ...el, kind: hasFrom && hasTo ? 'edge' : 'node' }, index);
    });
  }

  // Remap non-ASCII / numeric / overlong element IDs to safe internal IDs and keep steps/edges aligned.
  if (Array.isArray(root.elements)) {
    const idMap = new Map<string, string>();
    const usedIds = new Set<string>();
    root.elements.forEach((el, index) => {
      if (!isPlainObject(el)) return;
      if (type === 'graph' && el.kind === 'node') {
        const label = String(pick(el, ['label', 'name', 'text', 'title']) ?? '');
        let id = typeof el.id === 'string' ? el.id.trim() : '';
        const original = id || label;
        if (!ID_RE.test(id)) {
          id = `n${index + 1}`;
        }
        if (usedIds.has(id)) id = `n${index + 1}_${usedIds.size}`;
        el.id = id;
        usedIds.add(id);
        if (original) idMap.set(original, id);
        if (label) idMap.set(label, id);
      } else if (typeof el.id === 'string' && el.id.trim()) {
        const original = el.id.trim();
        let id = original;
        if (!ID_RE.test(id)) {
          id = `el${index + 1}`;
          while (usedIds.has(id)) id = `${id}_${usedIds.size}`;
          el.id = id;
          idMap.set(original, id);
        }
        usedIds.add(id);
      }
    });
    if (type === 'graph') {
      root.elements.forEach((el) => {
        if (!isPlainObject(el) || el.kind !== 'edge') return;
        for (const [key, canonical] of [['from', 'from'], ['to', 'to'], ['source', 'from'], ['target', 'to'], ['start', 'from'], ['end', 'to']] as const) {
          const value = el[key];
          if (typeof value !== 'string') continue;
          const mapped = idMap.get(value) ?? idMap.get(value.trim());
          if (mapped) el[canonical] = mapped;
        }
      });
    }
    if (Array.isArray(root.steps) && idMap.size > 0) {
      const remapIds = (list: unknown): unknown => {
        const arr = toStringList(list);
        if (!Array.isArray(arr)) return list;
        return arr.map((item) => (typeof item === 'string' ? (idMap.get(item) ?? idMap.get(item.trim()) ?? item) : item));
      };
      root.steps = root.steps.map((step) => {
        if (!isPlainObject(step)) return step;
        const copy = { ...step };
        if (copy.show !== undefined) copy.show = remapIds(copy.show);
        if (copy.hide !== undefined) copy.hide = remapIds(copy.hide);
        return copy;
      });
    }
  }

  root.view = normalizeViewInput(root.view);
  if (isPlainObject(root.params)) {
    root.params = Object.entries(root.params).map(([key, val]) => isPlainObject(val) ? { id: val.id ?? key, ...val } : val);
  }
  if (Array.isArray(root.params)) root.params = root.params.map((item, index) => normalizeParamInput(item, index));
  if (Array.isArray(root.steps)) root.steps = root.steps.map(normalizeStepInput);
  if (root.title === undefined) root.title = pick(root, ['name', 'heading']);
  if (root.caption === undefined) root.caption = pick(root, ['description', 'subtitle', 'note']);
  return root;
}

function parseElement(raw: unknown, index: number, vars: Set<string>, type: 'plot' | 'graph', view: DiagramView, paramDefaults: Record<string, number> = {}): DiagramElement {
  const where = `elements[${index}]`;
  if (!isPlainObject(raw)) fail(`${where} 必须是对象`);
  const kind = raw.kind;
  if (typeof kind !== 'string') fail(`${where}.kind 无效`);
  const id = readId(raw.id, `${where}.id`);
  const readAliasColor = (): DiagramColor | undefined => readFillColor(raw.fill) ?? readFillColor(raw.stroke);
  const base = (allowed: string[]): ElementBase => {
    const ownsFill = allowed.includes('fill');
    checkKeys(raw, ['kind', 'id', 'label', 'color', 'fill', 'stroke', ...allowed], where);
    const base: ElementBase = {};
    if (id !== undefined) base.id = id;
    if (raw.label !== undefined) base.label = readTextTemplate(raw.label, vars, `${where}.label`);
    const color = readColor(raw.color, `${where}.color`);
    if (color !== undefined) base.color = color;
    else if (!ownsFill) {
      const alias = readAliasColor();
      if (alias !== undefined) base.color = alias;
    }
    return base;
  };
  if (type === 'graph') {
    if (kind === 'node') {
      checkKeys(raw, ['kind', 'id', 'x', 'y', 'label', 'color', 'fill', 'shape', 'state', 'level'], where);
      if (id === undefined) fail(`${where}.id 不能为空`);
      const node: DiagramNodeElement = {
        kind: 'node',
        id,
        label: readStr(raw.label, `${where}.label`, 80) ?? id
      };
      if (raw.x !== undefined) node.x = readExpr(raw.x, vars, `${where}.x`);
      if (raw.y !== undefined) node.y = readExpr(raw.y, vars, `${where}.y`);
      const color = readColor(raw.color, `${where}.color`);
      if (color !== undefined) node.color = color;
      else {
        const alias = readFillColor(raw.fill);
        if (alias !== undefined) node.color = alias;
      }
      if (raw.shape !== undefined) {
        if (raw.shape !== 'circle' && raw.shape !== 'box') fail(`${where}.shape 无效`);
        node.shape = raw.shape;
      }
      if (raw.state !== undefined) {
        if (raw.state !== 'mastered' && raw.state !== 'learning' && raw.state !== 'weak') fail(`${where}.state 无效`);
        node.state = raw.state;
      }
      if (raw.level !== undefined) {
        const level = readNumberish(raw.level, `${where}.level`);
        if (!Number.isInteger(level) || level < 0 || level > 20) fail(`${where}.level 需为 0–20 的整数`);
        node.level = level;
      }
      return node;
    }
    if (kind === 'edge') {
      checkKeys(raw, ['kind', 'id', 'from', 'to', 'label', 'color', 'fill', 'directed', 'dashed'], where);
      if (typeof raw.from !== 'string' || typeof raw.to !== 'string' || !ID_RE.test(raw.from) || !ID_RE.test(raw.to)) {
        fail(`${where} 端点无效`);
      }
      const edge: DiagramEdgeElement = { kind: 'edge', from: raw.from, to: raw.to };
      if (id !== undefined) edge.id = id;
      const label = readStr(raw.label, `${where}.label`, 120);
      if (label !== undefined) edge.label = label;
      const color = readColor(raw.color, `${where}.color`);
      if (color !== undefined) edge.color = color;
      else {
        const alias = readFillColor(raw.fill);
        if (alias !== undefined) edge.color = alias;
      }
      if (raw.directed !== undefined) edge.directed = readBool(raw.directed, `${where}.directed`);
      if (raw.dashed !== undefined) edge.dashed = readBool(raw.dashed, `${where}.dashed`);
      return edge;
    }
    if (kind === 'label') {
      const baseProps = base(['x', 'y', 'text', 'align']);
      const label: DiagramLabelElement = {
        kind: 'label',
        x: readExpr(raw.x, vars, `${where}.x`),
        y: readExpr(raw.y, vars, `${where}.y`),
        text: readTextTemplate(raw.text, vars, `${where}.text`, true),
        ...baseProps
      };
      if (raw.align !== undefined) {
        const align = typeof raw.align === 'string' ? raw.align.trim().toLowerCase() : '';
        if (align === 'start') label.align = 'left';
        else if (align === 'middle') label.align = 'center';
        else if (align === 'end') label.align = 'right';
        else if (align === 'left' || align === 'center' || align === 'right') label.align = align;
        else fail(`${where}.align 无效`);
      }
      return label;
    }
    fail(`${where}.kind 不能用于关系图`);
  }

  if (kind === 'point') {
    const baseProps = base(['x', 'y', 'at', 'hollow']);
    let pointX = raw.x;
    let pointY = raw.y;
    if ((pointX === undefined || pointY === undefined) && raw.at !== undefined) {
      const [atX, atY] = readPoint(raw.at, vars, `${where}.at`);
      pointX ??= atX;
      pointY ??= atY;
    }
    const point: DiagramPointElement = {
      kind: 'point',
      x: readExpr(pointX, vars, `${where}.x`),
      y: readExpr(pointY, vars, `${where}.y`),
      ...baseProps
    };
    if (raw.hollow !== undefined) point.hollow = readBool(raw.hollow, `${where}.hollow`);
    return point;
  }
  if (kind === 'line' || kind === 'arrow') {
    const isArrow = kind === 'arrow';
    checkKeys(raw, isArrow
      ? ['kind', 'id', 'from', 'to', 'label', 'color', 'fill', 'dashed', 'width']
      : ['kind', 'id', 'from', 'to', 'label', 'color', 'fill', 'dashed', 'width', 'arrow'], where);
    const line: DiagramLineElement = {
      kind: 'line',
      from: readEndpoint(raw.from, vars, `${where}.from`),
      to: readEndpoint(raw.to, vars, `${where}.to`)
    };
    if (id !== undefined) line.id = id;
    const label = readStr(raw.label, `${where}.label`, 120);
    if (label !== undefined) line.label = label;
    const color = readColor(raw.color, `${where}.color`);
    if (color !== undefined) line.color = color;
    else {
      const alias = readFillColor(raw.fill);
      if (alias !== undefined) line.color = alias;
    }
    if (raw.dashed !== undefined) line.dashed = readBool(raw.dashed, `${where}.dashed`);
    const width = readWidth(raw.width, `${where}.width`);
    if (width !== undefined) line.width = width;
    if (isArrow) line.arrow = true;
    else if (raw.arrow !== undefined) {
      if (raw.arrow === 'both') line.arrow = 'both';
      else line.arrow = readBool(raw.arrow, `${where}.arrow`);
    }
    return line;
  }
  if (kind === 'curve') {
    const baseProps = base(['expr', 'from', 'to', 'xFrom', 'xTo', 'dashed', 'width']);
    let expr = '';
    let exprX: string | undefined;
    if (isPlainObject(raw.expr)) {
      const paramX = raw.expr.x ?? raw.expr.exprX;
      const paramY = raw.expr.y ?? raw.expr.exprY;
      if (paramX === undefined || paramY === undefined) fail(`${where}.expr 需要同时提供 x 与 y 表达式`);
      if ((typeof paramX !== 'string' && typeof paramX !== 'number') || (typeof paramY !== 'string' && typeof paramY !== 'number')) {
        fail(`${where}.expr 无效`);
      }
      exprX = stripEquationPrefix(String(paramX).trim(), 'x');
      expr = stripEquationPrefix(String(paramY).trim(), 'y');
      if (!exprX || !exprX.length || exprX.length > MAX_EXPR_LENGTH || !expr || expr.length > MAX_EXPR_LENGTH) {
        fail(`${where}.expr 无效`);
      }
      const paramVars = new Set([...vars, 't']);
      validateExpressionSyntax(exprX, paramVars, `${where}.expr.x`);
      validateExpressionSyntax(expr, paramVars, `${where}.expr.y`);
    } else {
      if (typeof raw.expr !== 'string' || !raw.expr.trim() || raw.expr.length > MAX_EXPR_LENGTH) {
        fail(`${where}.expr 无效`);
      }
      expr = stripEquationPrefix(raw.expr, 'y');
      const curveVars = new Set([...vars, 'x']);
      validateExpressionSyntax(expr, curveVars, `${where}.expr`);
    }
    const curve: DiagramCurveElement = { kind: 'curve', expr, ...baseProps };
    if (exprX !== undefined) curve.exprX = exprX;
    const curveFrom = raw.from ?? raw.xFrom;
    const curveTo = raw.to ?? raw.xTo;
    if (curveFrom !== undefined) curve.from = readExpr(curveFrom, vars, `${where}.from`);
    if (curveTo !== undefined) curve.to = readExpr(curveTo, vars, `${where}.to`);
    if (raw.dashed !== undefined) curve.dashed = readBool(raw.dashed, `${where}.dashed`);
    const width = readWidth(raw.width, `${where}.width`);
    if (width !== undefined) curve.width = width;
    return curve;
  }
  if (kind === 'region') {
    const baseProps = base([
      'points', 'between', 'betweenY', 'fill', 'opacity',
      'from', 'to', 'xFrom', 'xTo', 'yFrom', 'yTo',
      'top', 'bottom', 'upper', 'lower', 'left', 'right'
    ]);
    const region: DiagramRegionElement = { kind: 'region', ...baseProps };
    const betweenAsPoints = Array.isArray(raw.between) && raw.between.length >= 3 && raw.between.every(looksLikePoint);
    const hasPoints = raw.points !== undefined || betweenAsPoints;
    const hasBetween = (raw.between !== undefined && !betweenAsPoints) || (raw.top !== undefined && raw.bottom !== undefined);
    const hasBetweenY = raw.betweenY !== undefined || (raw.left !== undefined && raw.right !== undefined);
    const modes = [hasPoints, hasBetween, hasBetweenY].filter(Boolean).length;
    if (modes !== 1) fail(`${where} 需要且只能提供 points、between、betweenY 之一`);
    if (hasPoints) {
      const points = raw.points !== undefined ? raw.points : raw.between;
      if (!Array.isArray(points) || points.length < 3 || points.length > DIAGRAM_MAX_REGION_POINTS) {
        fail(`${where}.points 数量无效`);
      }
      region.points = points.map((point, i) => readPoint(point, vars, `${where}.points[${i}]`));
    } else if (hasBetween) {
      const shape = raw.between;
      let topRaw: unknown;
      let bottomRaw: unknown;
      let fromRaw: unknown = raw.from ?? raw.xFrom;
      let toRaw: unknown = raw.to ?? raw.xTo;
      if (Array.isArray(shape)) {
        if (shape.length !== 2) fail(`${where}.between 需要两条边界表达式`);
        topRaw = shape[0];
        bottomRaw = shape[1];
      } else if (isPlainObject(shape)) {
        checkKeys(shape, ['top', 'bottom', 'upper', 'lower', 'from', 'to'], `${where}.between`);
        topRaw = shape.top ?? shape.upper;
        bottomRaw = shape.bottom ?? shape.lower;
        if (shape.from !== undefined) fromRaw = shape.from;
        if (shape.to !== undefined) toRaw = shape.to;
      } else if (shape === undefined) {
        topRaw = raw.top ?? raw.upper;
        bottomRaw = raw.bottom ?? raw.lower;
      } else {
        fail(`${where}.between 必须是对象或两条边界的数组`);
      }
      if (topRaw === undefined || bottomRaw === undefined) fail(`${where}.between 无效`);
      const from = fromRaw === undefined ? view.xMin : readExpr(fromRaw, vars, `${where}.between.from`);
      const to = toRaw === undefined ? view.xMax : readExpr(toRaw, vars, `${where}.between.to`);
      let top = readBoundaryExpr(topRaw, `${where}.between.top`, 'y');
      let bottom = readBoundaryExpr(bottomRaw, `${where}.between.bottom`, 'y');
      const regionVars = new Set([...vars, 'x']);
      validateExpressionSyntax(top, regionVars, `${where}.between.top`);
      validateExpressionSyntax(bottom, regionVars, `${where}.between.bottom`);
      if (Array.isArray(shape)) {
        const [low, high] = sortBoundaryPair(top, bottom, from, to, paramDefaults, vars, 'x');
        bottom = low;
        top = high;
      }
      region.between = { top, bottom, from, to };
    } else if (hasBetweenY) {
      const shape = raw.betweenY;
      let leftRaw: unknown;
      let rightRaw: unknown;
      let fromRaw: unknown = raw.yFrom ?? raw.from;
      let toRaw: unknown = raw.yTo ?? raw.to;
      if (Array.isArray(shape)) {
        if (shape.length !== 2) fail(`${where}.betweenY 需要两条边界表达式`);
        leftRaw = shape[0];
        rightRaw = shape[1];
      } else if (isPlainObject(shape)) {
        checkKeys(shape, ['left', 'right', 'xLeft', 'xRight', 'from', 'to'], `${where}.betweenY`);
        leftRaw = shape.left ?? shape.xLeft;
        rightRaw = shape.right ?? shape.xRight;
        if (shape.from !== undefined) fromRaw = shape.from;
        if (shape.to !== undefined) toRaw = shape.to;
      } else if (shape === undefined) {
        leftRaw = raw.left;
        rightRaw = raw.right;
      } else {
        fail(`${where}.betweenY 必须是对象或两条边界的数组`);
      }
      if (leftRaw === undefined || rightRaw === undefined) fail(`${where}.betweenY 无效`);
      const from = fromRaw === undefined ? view.yMin : readExpr(fromRaw, vars, `${where}.betweenY.from`);
      const to = toRaw === undefined ? view.yMax : readExpr(toRaw, vars, `${where}.betweenY.to`);
      let left = readBoundaryExpr(leftRaw, `${where}.betweenY.left`, 'x');
      let right = readBoundaryExpr(rightRaw, `${where}.betweenY.right`, 'x');
      const regionVars = new Set([...vars, 'y']);
      validateExpressionSyntax(left, regionVars, `${where}.betweenY.left`);
      validateExpressionSyntax(right, regionVars, `${where}.betweenY.right`);
      if (Array.isArray(shape)) {
        const [low, high] = sortBoundaryPair(left, right, from, to, paramDefaults, vars, 'y');
        left = low;
        right = high;
      }
      region.betweenY = { left, right, from, to };
    }
    const fill = readColor(raw.fill, `${where}.fill`);
    if (fill !== undefined) region.fill = fill;
    const opacity = readOpacity(raw.opacity, `${where}.opacity`);
    if (opacity !== undefined) region.opacity = opacity;
    return region;
  }
  if (kind === 'sector') {
    const baseProps = base(['cx', 'cy', 'r', 'innerR', 'startAngle', 'endAngle', 'fill', 'opacity']);
    const sector: DiagramSectorElement = {
      kind: 'sector',
      cx: readExpr(raw.cx, vars, `${where}.cx`),
      cy: readExpr(raw.cy, vars, `${where}.cy`),
      r: readExpr(raw.r, vars, `${where}.r`),
      startAngle: readExpr(raw.startAngle, vars, `${where}.startAngle`),
      endAngle: readExpr(raw.endAngle, vars, `${where}.endAngle`),
      ...baseProps
    };
    if (raw.innerR !== undefined) sector.innerR = readExpr(raw.innerR, vars, `${where}.innerR`);
    const fill = readColor(raw.fill, `${where}.fill`);
    if (fill !== undefined) sector.fill = fill;
    const opacity = readOpacity(raw.opacity, `${where}.opacity`);
    if (opacity !== undefined) sector.opacity = opacity;
    return sector;
  }
  if (kind === 'arc') {
    const baseProps = base(['cx', 'cy', 'r', 'startAngle', 'endAngle', 'dashed', 'width']);
    const arc: DiagramArcElement = {
      kind: 'arc',
      cx: readExpr(raw.cx, vars, `${where}.cx`),
      cy: readExpr(raw.cy, vars, `${where}.cy`),
      r: readExpr(raw.r, vars, `${where}.r`),
      startAngle: readExpr(raw.startAngle, vars, `${where}.startAngle`),
      endAngle: readExpr(raw.endAngle, vars, `${where}.endAngle`),
      ...baseProps
    };
    if (raw.dashed !== undefined) arc.dashed = readBool(raw.dashed, `${where}.dashed`);
    const width = readWidth(raw.width, `${where}.width`);
    if (width !== undefined) arc.width = width;
    return arc;
  }
  if (kind === 'label') {
    const baseProps = base(['x', 'y', 'text', 'align']);
    const label: DiagramLabelElement = {
      kind: 'label',
      x: readExpr(raw.x, vars, `${where}.x`),
      y: readExpr(raw.y, vars, `${where}.y`),
      text: readTextTemplate(raw.text, vars, `${where}.text`, true),
      ...baseProps
    };
    if (raw.align !== undefined) {
      const align = typeof raw.align === 'string' ? raw.align.trim().toLowerCase() : '';
      if (align === 'start') label.align = 'left';
      else if (align === 'middle') label.align = 'center';
      else if (align === 'end') label.align = 'right';
      else if (align === 'left' || align === 'center' || align === 'right') label.align = align;
      else fail(`${where}.align 无效`);
    }
    return label;
  }
  if (kind === 'seq') {
    const baseProps = base(['items', 'x', 'y', 'cellWidth', 'cellHeight', 'lo', 'hi', 'mid']);
    if (!Array.isArray(raw.items) || raw.items.length < 1 || raw.items.length > DIAGRAM_MAX_SEQ_ITEMS) {
      fail(`${where}.items 数量无效`);
    }
    const seq: DiagramSeqElement = {
      kind: 'seq',
      items: raw.items.map((item, i) => readExpr(item, vars, `${where}.items[${i}]`)),
      ...baseProps
    };
    for (const key of ['x', 'y', 'cellWidth', 'cellHeight', 'lo', 'hi', 'mid'] as const) {
      if (raw[key] !== undefined) seq[key] = readExpr(raw[key], vars, `${where}.${key}`);
    }
    return seq;
  }
  if (kind === 'vector') {
    const baseProps = base(['from', 'to', 'showComponents', 'dashed', 'width', 'opacity']);
    const vector: DiagramVectorElement = {
      kind: 'vector',
      from: readEndpoint(raw.from, vars, `${where}.from`),
      to: readEndpoint(raw.to, vars, `${where}.to`),
      ...baseProps
    };
    if (raw.showComponents !== undefined) vector.showComponents = readBool(raw.showComponents, `${where}.showComponents`);
    if (raw.dashed !== undefined) vector.dashed = readBool(raw.dashed, `${where}.dashed`);
    const width = readWidth(raw.width, `${where}.width`);
    if (width !== undefined) vector.width = width;
    const opacity = readOpacity(raw.opacity, `${where}.opacity`);
    if (opacity !== undefined) vector.opacity = opacity;
    return vector;
  }
  if (kind === 'vectorField') {
    const baseProps = base(['exprX', 'exprY', 'expr', 'xFrom', 'xTo', 'yFrom', 'yTo', 'cols', 'rows', 'normalize', 'scale', 'opacity']);
    const fieldVars = new Set([...vars, 'x', 'y']);
    const exprObj = isPlainObject(raw.expr) ? raw.expr : undefined;
    const exprX = raw.exprX ?? exprObj?.x ?? exprObj?.exprX;
    const exprY = raw.exprY ?? exprObj?.y ?? exprObj?.exprY;
    if (typeof exprX !== 'string' || !exprX.trim() || exprX.length > MAX_EXPR_LENGTH) fail(`${where}.exprX 无效`);
    if (typeof exprY !== 'string' || !exprY.trim() || exprY.length > MAX_EXPR_LENGTH) fail(`${where}.exprY 无效`);
    validateExpressionSyntax(exprX.trim(), fieldVars, `${where}.exprX`);
    validateExpressionSyntax(exprY.trim(), fieldVars, `${where}.exprY`);
    const vectorField: DiagramVectorFieldElement = {
      kind: 'vectorField',
      exprX: exprX.trim(),
      exprY: exprY.trim(),
      ...baseProps
    };
    for (const key of ['xFrom', 'xTo', 'yFrom', 'yTo'] as const) {
      if (raw[key] !== undefined) vectorField[key] = readExpr(raw[key], vars, `${where}.${key}`);
    }
    for (const key of ['cols', 'rows'] as const) {
      if (raw[key] !== undefined) {
        const n = readNumberish(raw[key], `${where}.${key}`);
        if (!Number.isInteger(n) || n < 3 || n > 12) fail(`${where}.${key} 需为 3–12 的整数`);
        vectorField[key] = n;
      }
    }
    if (raw.normalize !== undefined) vectorField.normalize = readBool(raw.normalize, `${where}.normalize`);
    if (raw.scale !== undefined) {
      const scale = readNumberish(raw.scale, `${where}.scale`);
      if (scale < 0.2 || scale > 2) fail(`${where}.scale 需在 0.2–2 之间`);
      vectorField.scale = scale;
    }
    const opacity = readOpacity(raw.opacity, `${where}.opacity`);
    if (opacity !== undefined) vectorField.opacity = opacity;
    return vectorField;
  }
  if (kind === 'bar') {
    const baseProps = base(['x', 'y', 'width', 'height', 'opacity']);
    const bar: DiagramBarElement = {
      kind: 'bar',
      x: readExpr(raw.x, vars, `${where}.x`),
      y: readExpr(raw.y, vars, `${where}.y`),
      width: readExpr(raw.width, vars, `${where}.width`),
      height: readExpr(raw.height, vars, `${where}.height`),
      ...baseProps
    };
    const opacity = readOpacity(raw.opacity, `${where}.opacity`);
    if (opacity !== undefined) bar.opacity = opacity;
    return bar;
  }
  if (kind === 'matrix') {
    const baseProps = base(['rows', 'x', 'y', 'cellWidth', 'cellHeight']);
    if (!Array.isArray(raw.rows) || raw.rows.length < 1 || raw.rows.length > 12) fail(`${where}.rows 数量无效`);
    const rows = raw.rows.map((row, r) => {
      if (!Array.isArray(row) || row.length < 1 || row.length > 12) fail(`${where}.rows[${r}] 数量无效`);
      return row.map((cell, c) => {
        if (typeof cell === 'number') return readNum(cell, `${where}.rows[${r}][${c}]`);
        if (typeof cell === 'string') return readTextTemplate(cell, vars, `${where}.rows[${r}][${c}]`, true) as string;
        fail(`${where}.rows[${r}][${c}] 必须是数字或文字`);
      });
    });
    const matrix: DiagramMatrixElement = { kind: 'matrix', rows, ...baseProps };
    for (const key of ['x', 'y', 'cellWidth', 'cellHeight'] as const) {
      if (raw[key] !== undefined) matrix[key] = readExpr(raw[key], vars, `${where}.${key}`);
    }
    return matrix;
  }
  if (kind === 'trace') {
    const baseProps = base(['expr', 'at', 'from', 'to', 'xFrom', 'xTo', 'tangent', 'dashed', 'width']);
    if (typeof raw.expr !== 'string' || !raw.expr.trim() || raw.expr.length > MAX_EXPR_LENGTH) fail(`${where}.expr 无效`);
    const expr = stripEquationPrefix(raw.expr, 'y');
    const traceVars = new Set([...vars, 'x']);
    validateExpressionSyntax(expr, traceVars, `${where}.expr`);
    const trace: DiagramTraceElement = {
      kind: 'trace',
      expr,
      at: readExpr(raw.at, vars, `${where}.at`),
      ...baseProps
    };
    const traceFrom = raw.from ?? raw.xFrom;
    const traceTo = raw.to ?? raw.xTo;
    if (traceFrom !== undefined) trace.from = readExpr(traceFrom, vars, `${where}.from`);
    if (traceTo !== undefined) trace.to = readExpr(traceTo, vars, `${where}.to`);
    if (raw.tangent !== undefined) trace.tangent = readBool(raw.tangent, `${where}.tangent`);
    if (raw.dashed !== undefined) trace.dashed = readBool(raw.dashed, `${where}.dashed`);
    const width = readWidth(raw.width, `${where}.width`);
    if (width !== undefined) trace.width = width;
    return trace;
  }
  fail(`${where}.kind 不是支持的图元`);
}

function parseAnimation(raw: unknown, params: DiagramParam[]): DiagramAnimation | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) fail('animation 必须是对象');
  checkKeys(raw, ['param', 'from', 'to', 'duration', 'loop', 'autoplay', 'ease'], 'animation');
  if (typeof raw.param !== 'string' || !raw.param.trim()) fail('animation.param 无效');
  const param = params.find((item) => item.id === raw.param);
  if (!param) fail(`animation.param 引用了不存在的参数 ${raw.param}`);
  const from = raw.from === undefined ? param.min : readNumberish(raw.from, 'animation.from');
  const to = raw.to === undefined ? param.max : readNumberish(raw.to, 'animation.to');
  if (from === to) fail('animation.from 与 animation.to 不能相同');
  const rawDuration = raw.duration === undefined ? 4000 : readNumberish(raw.duration, 'animation.duration');
  if (!Number.isFinite(rawDuration) || rawDuration <= 0) fail('animation.duration 必须是正数');
  const duration = Math.max(200, Math.min(120000, Math.round(rawDuration)));
  const loop = raw.loop === undefined ? true : readBool(raw.loop, 'animation.loop');
  const autoplay = raw.autoplay === undefined ? true : readBool(raw.autoplay, 'animation.autoplay');
  const rawEase = typeof raw.ease === 'string' ? raw.ease.trim().toLowerCase() : '';
  let ease: 'linear' | 'ease' = 'linear';
  if (rawEase === 'ease' || rawEase === 'ease-in-out' || rawEase === 'easeinout') ease = 'ease';
  else if (rawEase && rawEase !== 'linear') fail('animation.ease 只能是 linear 或 ease');
  param.min = Math.min(param.min, from);
  param.max = Math.max(param.max, to);
  return { param: param.id, from, to, duration, loop, autoplay, ease };
}

function parseSteps(raw: unknown, ids: Set<string>, params: DiagramParam[]): DiagramStep[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > DIAGRAM_MAX_STEPS) fail('steps 数量超出限制');
  const paramById = new Map(params.map((param) => [param.id, param]));
  return raw.map((item, index) => {
    const where = `steps[${index}]`;
    if (!isPlainObject(item)) fail(`${where} 必须是对象`);
    checkKeys(item, ['label', 'detail', 'show', 'hide', 'params', 'hideLabels', 'duration', 'autoplay'], where);
    const labelText = readStr(item.label, `${where}.label`, 160);
    const step: DiagramStep = {
      label: labelText?.trim() || `步骤 ${index + 1}`
    };
    const detail = readStr(item.detail, `${where}.detail`, 300);
    if (detail !== undefined) step.detail = detail;
    const show = readIdList(item.show, `${where}.show`);
    if (show !== undefined) {
      const kept = show.filter((id) => ids.has(id));
      if (kept.length) step.show = kept;
    }
    const hide = readIdList(item.hide, `${where}.hide`);
    if (hide !== undefined) {
      const kept = hide.filter((id) => ids.has(id));
      if (kept.length) step.hide = kept;
    }
    if (item.params !== undefined) {
      if (!isPlainObject(item.params)) fail(`${where}.params 必须是对象`);
      const values: Record<string, number> = {};
      for (const [key, value] of Object.entries(item.params)) {
        const param = paramById.get(key);
        if (!param) continue;
        const num = readNumberish(value, `${where}.params.${key}`);
        // Keep step values usable even when the author gave a narrower slider range.
        param.min = Math.min(param.min, num);
        param.max = Math.max(param.max, num);
        values[key] = num;
      }
      if (Object.keys(values).length) step.params = values;
    }
    if (item.hideLabels !== undefined) step.hideLabels = readBool(item.hideLabels, `${where}.hideLabels`);
    if (item.duration !== undefined) {
      const duration = readNumberish(item.duration, `${where}.duration`);
      if (duration < 100 || duration > 12000) fail(`${where}.duration 需在 100–12000 毫秒之间`);
      step.duration = duration;
    }
    if (item.autoplay !== undefined) step.autoplay = readBool(item.autoplay, `${where}.autoplay`);
    return step;
  });
}

/** Computes an automatic padded view box when a plot omits `view`, so elements stay framed. */
function inferPlotView(elements: DiagramElement[], paramDefaults: Record<string, number>): DiagramView {
  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  const ev = (expr: NumExpr | undefined, extra: Record<string, number> = {}): number => {
    if (expr === undefined) return NaN;
    if (typeof expr === 'number') return Number.isFinite(expr) ? expr : NaN;
    try {
      return evaluateDiagramExpression(expr, { ...paramDefaults, ...extra });
    } catch {
      return NaN;
    }
  };
  const track = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e5 || Math.abs(y) > 1e5) return;
    if (x < xMin) xMin = x;
    if (x > xMax) xMax = x;
    if (y < yMin) yMin = y;
    if (y > yMax) yMax = y;
  };
  for (const el of elements) {
    if (el.kind === 'point' || el.kind === 'label') {
      track(ev(el.x), ev(el.y));
    } else if (el.kind === 'line' || el.kind === 'vector') {
      track(ev(el.from[0]), ev(el.from[1]));
      track(ev(el.to[0]), ev(el.to[1]));
    } else if (el.kind === 'arc' || el.kind === 'sector') {
      const cx = ev(el.cx);
      const cy = ev(el.cy);
      const r = Math.abs(ev(el.r));
      if (Number.isFinite(cx) && Number.isFinite(cy) && Number.isFinite(r) && r > 0) {
        track(cx - r, cy - r);
        track(cx + r, cy + r);
      }
    } else if (el.kind === 'bar') {
      const x = ev(el.x);
      const y = ev(el.y);
      const w = ev(el.width);
      const h = ev(el.height);
      track(x, y);
      track(x + w, y + h);
    } else if (el.kind === 'region') {
      if (el.points) {
        for (const [px, py] of el.points) track(ev(px), ev(py));
      } else if (el.between) {
        const from = ev(el.between.from);
        const to = ev(el.between.to);
        if (Number.isFinite(from) && Number.isFinite(to) && from !== to) {
          for (let i = 0; i <= 12; i++) {
            const x = from + ((to - from) * i) / 12;
            track(x, ev(el.between.top, { x }));
            track(x, ev(el.between.bottom, { x }));
          }
        }
      } else if (el.betweenY) {
        const from = ev(el.betweenY.from);
        const to = ev(el.betweenY.to);
        if (Number.isFinite(from) && Number.isFinite(to) && from !== to) {
          for (let i = 0; i <= 12; i++) {
            const y = from + ((to - from) * i) / 12;
            track(ev(el.betweenY.left, { y }), y);
            track(ev(el.betweenY.right, { y }), y);
          }
        }
      }
    } else if (el.kind === 'curve') {
      const from = ev(el.from ?? (el.exprX ? 0 : -5));
      const to = ev(el.to ?? (el.exprX ? 1 : 5));
      if (Number.isFinite(from) && Number.isFinite(to) && from !== to) {
        for (let i = 0; i <= 16; i++) {
          const t = from + ((to - from) * i) / 16;
          const x = el.exprX ? ev(el.exprX, { t }) : t;
          const y = ev(el.expr, el.exprX ? { t } : { x });
          track(x, y);
        }
      }
    } else if (el.kind === 'trace') {
      const at = ev(el.at);
      track(at, ev(el.expr, { x: at }));
    } else if (el.kind === 'seq') {
      const x0 = ev(el.x ?? 0);
      const y0 = ev(el.y ?? 0);
      const cw = ev(el.cellWidth ?? 1);
      const ch = ev(el.cellHeight ?? 0.8);
      track(x0, y0 - ch / 2);
      track(x0 + el.items.length * cw, y0 + ch / 2);
    }
  }
  if (![xMin, xMax, yMin, yMax].every(Number.isFinite)) {
    return { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  }
  const dx = xMax - xMin;
  const dy = yMax - yMin;
  const padX = dx > 1e-6 ? dx * 0.14 : 1;
  const padY = dy > 1e-6 ? dy * 0.14 : 1;
  return {
    xMin: xMin - padX,
    xMax: xMax + padX,
    yMin: yMin - padY,
    yMax: yMax + padY
  };
}

/** Parses and validates a versioned diagram JSON payload. Never throws. */
export function parseDiagramSpec(raw: string): DiagramParseResult {
  try {
    const parsed = normalizeDiagramRoot(checkRawLimits(String(raw ?? '').trim()));
    if (!isPlainObject(parsed)) fail('图形数据必须是对象');
    const value = parsed;
    checkKeys(value, ['version', 'type', 'title', 'caption', 'density', 'view', 'params', 'elements', 'steps', 'animation', 'predict', 'hideLabels'], '图形');
    if (value.version !== undefined && Number(value.version) !== DIAGRAM_VERSION) fail('不支持的图形版本');
    const rawType = typeof value.type === 'string' ? value.type.trim().toLowerCase() : '';
    const inferredType = rawType;
    if (inferredType !== 'plot' && inferredType !== 'graph') fail('图形类型无效');
    const diagramType: 'plot' | 'graph' = inferredType;
    const title = readStr(value.title, 'title', 120);
    const hasExplicitView = isPlainObject(value.view);
    const view = parseView(value.view, diagramType);
    const params = parseParams(value.params);
    const animation = parseAnimation(value.animation, params);
    const paramIds = new Set(params.map((param) => param.id));
    const paramDefaults = Object.fromEntries(params.map((param) => [param.id, param.value]));
    const vars = new Set(paramIds);
    if (!Array.isArray(value.elements)) fail('缺少 elements 图元列表');
    if (value.elements.length > DIAGRAM_MAX_ELEMENTS) fail('图元数量超出限制');
    const elements: DiagramElement[] = [];
    const ids = new Set<string>();
    const nodeIds = new Set<string>();
    const warnings: string[] = [];
    let firstElementError: string | undefined;
    value.elements.forEach((item, index) => {
      try {
        const element = parseElement(item, index, vars, diagramType, view, paramDefaults);
        if (element.id !== undefined) {
          if (ids.has(element.id)) {
            firstElementError ??= `图元标识 ${element.id} 重复`;
            warnings.push(`跳过重复图元 ${element.id}`);
            return;
          }
          ids.add(element.id);
          if (element.kind === 'node') nodeIds.add(element.id);
        }
        elements.push(element);
      } catch (error) {
        if (!(error instanceof DiagramError)) throw error;
        firstElementError ??= error.message;
        warnings.push(error.message);
      }
    });
    if (value.elements.length > 0 && elements.length === 0) fail(firstElementError ?? '图形数据无效');
    if (diagramType === 'graph') {
      const before = elements.length;
      const kept = elements.filter((element) =>
        element.kind !== 'edge' || (nodeIds.has(element.from) && nodeIds.has(element.to)));
      if (kept.length !== before) {
        if (!kept.some((element) => element.kind === 'node')) fail('边引用了不存在的节点');
        warnings.push('已跳过引用不存在节点的边');
        elements.length = 0;
        elements.push(...kept);
      }
    }
    const finalView = diagramType === 'plot' && !hasExplicitView && elements.length > 0
      ? inferPlotView(elements, paramDefaults)
      : view;
    const steps = parseSteps(value.steps, ids, params);
    const spec: DiagramSpec = {
      version: DIAGRAM_VERSION,
      type: diagramType,
      view: finalView,
      params,
      elements,
      steps
    };
    if (title !== undefined) spec.title = title;
    if (animation !== undefined) spec.animation = animation;
    if (value.caption !== undefined) spec.caption = readTextTemplate(value.caption, vars, 'caption');
    if (value.density !== undefined) {
      const density = readDensity(value.density);
      if (density !== undefined) spec.density = density;
    }
    const predict = readStr(value.predict, 'predict', 160);
    if (predict !== undefined) spec.predict = predict;
    if (value.hideLabels !== undefined) spec.hideLabels = readBool(value.hideLabels, 'hideLabels');
    return warnings.length ? { ok: true, spec, warnings } : { ok: true, spec };
  } catch (error) {
    if (error instanceof DiagramError) return { ok: false, error: error.message };
    return { ok: false, error: '图形数据无效' };
  }
}

// ---------- Shared format example (used by both the prompt and the parser tests) ----------

const DIAGRAM_EXAMPLE_RAW = {
  version: 1,
  type: 'plot',
  title: '极坐标面积元',
  caption: '蓝色扇环是面积微元，弧长约为 r·Δθ；观察半径变大时弧长和面积如何变化。',
  density: 'clean',
  view: { xMin: -0.4, xMax: 3.4, yMin: -0.4, yMax: 2.4, equalAspect: true },
  params: [{ id: 'r', label: '半径 r', min: 1, max: 3, step: 0.1, value: 1.5 }],
  elements: [
    {
      id: 'piece',
      kind: 'sector',
      cx: 0,
      cy: 0,
      r: 'r',
      innerR: 'max(0,r-0.3)',
      startAngle: 0,
      endAngle: 40,
      fill: 'accent',
      opacity: 0.3
    },
    {
      kind: 'line',
      from: [0, 0],
      to: ['r*cosd(20)', 'r*sind(20)'],
      label: '半径 r = {r}'
    },
    {
      id: 'arcText',
      kind: 'label',
      x: 'r*cosd(20)+0.25',
      y: 'r*sind(20)+0.25',
      text: '弧长 ≈ {r*0.7}'
    }
  ],
  steps: [
    { label: '拖动半径，观察微元变化', params: { r: 1.5 } },
    { label: '半径加倍：弧长和微元加倍', params: { r: 3 } }
  ],
  predict: '半径加倍时，弧长和面积微元会怎样变化？'
};

export const DIAGRAM_FORMAT_EXAMPLE = JSON.stringify(DIAGRAM_EXAMPLE_RAW);

export function cleanDiagramLabel(value: string, max = 18): string {
  const clean = String(value ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const chars = Array.from(clean);
  if (chars.length <= max) return clean;
  return chars.slice(0, Math.max(1, max - 1)).join('').trimEnd() + '…';
}

export const DIAGRAM_KIND_GUIDES: Record<DiagramKind, string> = {
  function: '函数/导数图：type:"plot"；用 curve 画主图像（accent 或 blue，线宽 2.2–2.6），trace 标一个动点与切线，参数放进 params；最多再加 2 条辅助曲线（gray 虚线或淡色），标注不超过 4 个。',
  geometry: '几何图：type:"plot"，view.equalAspect:true；用 point/line/arrow/arc/sector/region 画点、边、角与阴影；主体用 accent 或 blue，重点边与阴影用 orange/red，辅助线用 gray+dashed；颜色不超过 3 种，标注只留关键点。',
  region: '积分区域/换序：type:"plot"；用 region(between/betweenY/points) 画淡色阴影（opacity 0.16–0.24），主体边界用 2–2.4 线宽，方向箭头用 orange/red，steps≤4 分步展示；需要投影或截面时另起第二张图，不要塞进同一张。',
  flow: '流程/算法：type:"graph"；node 写短动作（≤8 字），edge 用 directed:true，分支标签只写关键词；省略 node 坐标让渲染器自动布局；节点不超过 8 个，颜色不超过 2 种。',
  knowledge: '知识依赖图：type:"graph"；node 用短名称（≤8 字），可用 state:mastered/learning/weak 标掌握度、level 指定前置层（仅给需要对照的节点上状态色，其余保持默认色）；依赖边用 edge directed:true 从前置指向后续，边标签≤3 个，箭头含义写在 caption；节点不超过 8 个，避免长距离跨层边。',
  compare: '概念对照：用左右同尺度曲线/区域（主色 accent/blue 对强调色 orange，最多 2 种颜色）或两组 graph 节点突出差异；把结论写进 caption，不在图内写长段解释。',
  data: '数据/统计：type:"plot"；用 bar/curve/point/line 表达数据与趋势，主色 blue 或 green、强调色 orange，轴线与网格用 gray；标明单位与真实来源；不要虚构数据。',
  vector: '向量/方向：type:"plot"；单个向量用 vector(from,to,showComponents) 或 line+arrow；场用 vectorField(exprX,exprY) 采样网格箭头，网格 5×5 到 7×7，颜色 blue 或 green，normalize:true 只看方向、false 看强弱（配合 params 滑块）；只保留一个公式标签并放图区左上，方向与正负号必须和正文一致。'
};

export const DIAGRAM_PROMPT_GUIDE = `涉及空间关系、几何与积分区域、函数/参数变化、方向与向量、流程/算法、知识体系或概念对照时，优先用图辅助理解（用户说“画出来”“还是很难理解”“太抽象”时一定要配图）；简单代数、事实查询、装饰或重复表达不配图。
先做视觉规划：每张图只回答一个具体问题；把图放在对应讲解段落之后、解释之前，图文邻近，不要堆到文末。通常 1 张，复杂内容最多 2 张且每张承担不同任务（如区域图 + 投影图）。
保持清爽和好看：title ≤ 16 字；核心标注 ≤ 4 个、每个 ≤ 12 字；长解释放正文或 caption（1–2 句，说明看哪里、得出什么）；不要用 label 写长句；默认不显示坐标刻度数字；步骤 ≤ 4 步、每步 label ≤ 18 字，detail 默认折叠。图前用一两句说明看什么，图后用文字接着推导。
配色与结构：每张图只选 1 个主色（accent/blue/green）+ 1 个强调色（orange/red），其余辅助线、坐标轴和网格统一用 gray，不要把所有颜色轮流用上；颜色统一写在 color（region、sector 的填充色用 fill），不要写 stroke 等 SVG 属性；主体线宽 2–2.6，辅助线 1–1.4 且必要时 dashed；坐标范围给元素留 10%–15% 边距，元素居中，按“主体 → 辅助/高亮 → 标注”的顺序组织，避免元素堆叠或贴边。
只输出一个 \`\`\`${DIAGRAM_FENCE} 代码块，内容是 version 1 的 JSON；不要输出 HTML、SVG、脚本、事件属性或任何外链。含可变参数的几何关系请放进 params 做成滑块，并在 label 中用 {表达式} 插值；区域换序或算法过程用 steps 分步展示。连续运动（如匀速圆周运动、波、振动）把角度或时间做成参数，用表达式驱动点、向量、圆弧与标注，并声明 animation 自动播放；例如匀速圆周运动：params 放 theta(0–360)，粒子与速度/洛伦兹力向量用 cosd(theta)/sind(theta) 表达，arc 的 endAngle 随 theta 增长画出完整轨迹，animation:{param:"theta",from:0,to:360,duration:4000,loop:true}。density 默认 "clean"（隐藏刻度数字与多余标注），确有读数必要时才写 "detailed"。
示例：
\`\`\`${DIAGRAM_FENCE}
${DIAGRAM_FORMAT_EXAMPLE}
\`\`\`
字段：version(1)、type("plot"|"graph")、title?、caption?、density?("clean"|"detailed")、view{xMin,xMax,yMin,yMax,xLabel?,yLabel?,grid?,equalAspect?}、params[{id,label,min,max,step?,value,unit?,interactive?}]、elements、steps[{label,detail?,show?,hide?,params?,hideLabels?,duration?,autoplay?}]、animation{param,from?,to?,duration?,loop?,autoplay?,ease?}、predict?、hideLabels?。
plot 图元：point、line/arrow、curve、region(points|between|betweenY)、sector、arc、label、seq、vector、vectorField(exprX,exprY,xFrom?,xTo?,yFrom?,yTo?,cols?,rows?,normalize?,scale?)、bar、matrix、trace。graph 图元：node{id,x?,y?,label,shape?,state?(mastered|learning|weak),level?}、edge{from,to,label?,directed?,dashed?}（省略坐标会自动按依赖分层；level 可指定层）。
坐标与文字可写算术表达式（参数 id 或 x/y；支持 + - * / ^、pi、sqrt、abs、min、max、sin/cos/tan 及 sind/cosd/tand）；文字用 {表达式} 插值。steps 的 show/hide 按 id 控制显隐；需要先预测再揭晓时设置 predict 与 hideLabels:true。`;

export function diagramPromptGuide(kind?: DiagramKind): string {
  if (!kind) return DIAGRAM_PROMPT_GUIDE;
  return `${DIAGRAM_PROMPT_GUIDE}\n【本图类型】${DIAGRAM_KIND_GUIDES[kind]}`;
}

// Compile-time sanity check: the shared example must always remain a valid diagram.
const exampleCheck = parseDiagramSpec(DIAGRAM_FORMAT_EXAMPLE);
if (!exampleCheck.ok) {
  throw new Error(`DIAGRAM_FORMAT_EXAMPLE invalid: ${exampleCheck.error}`);
}
