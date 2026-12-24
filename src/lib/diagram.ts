// Safe, versioned declarative diagram specs for AI answers.
// The AI only writes a JSON `lo-diagram` fence. This module validates every allowed primitive,
// property, expression and numeric bound before the UI renders a local SVG. Nothing here
// executes scripts, uses eval/Function, accepts HTML/raw SVG or loads external resources.

export const DIAGRAM_FENCE = 'lo-diagram';
export const DIAGRAM_VERSION = 1;
export const DIAGRAM_MAX_CHARS = 14000;
export const DIAGRAM_MAX_ELEMENTS = 70;
export const DIAGRAM_MAX_PARAMS = 6;
export const DIAGRAM_MAX_STEPS = 40;
export const DIAGRAM_MAX_SEQ_ITEMS = 40;
export const DIAGRAM_MAX_REGION_POINTS = 200;
const MAX_JSON_DEPTH = 12;
const MAX_JSON_NODES = 3000;
const MAX_NUMBER = 1_000_000;
const MAX_STRING = 300;
const MAX_EXPR_LENGTH = 160;
const MAX_EXPR_DEPTH = 24;
const MAX_EXPR_TOKENS = 180;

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
  expr: string;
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

/** Layered dependency layout shared by the interactive and static graph renderers. */
export function layoutDiagramGraph(
  nodes: DiagramGraphNodeInput[],
  edges: Array<{ from: string; to: string }>
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  if (nodes.length === 0) return positions;
  const ids = nodes.map((node) => node.id);
  const known = new Set(ids);
  const adjacency = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  for (const id of ids) {
    adjacency.set(id, []);
    indegree.set(id, 0);
  }
  for (const edge of edges) {
    if (!known.has(edge.from) || !known.has(edge.to)) continue;
    adjacency.get(edge.from)!.push(edge.to);
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
  }
  const depth = new Map<string, number>();
  const queue: string[] = [];
  for (const id of ids) {
    if ((indegree.get(id) ?? 0) === 0) {
      depth.set(id, 0);
      queue.push(id);
    }
  }
  if (queue.length === 0) {
    depth.set(ids[0], 0);
    queue.push(ids[0]);
  }
  const expand = () => {
    while (queue.length > 0) {
      const current = queue.shift()!;
      const currentDepth = depth.get(current) ?? 0;
      for (const next of adjacency.get(current) ?? []) {
        if (depth.has(next)) continue;
        depth.set(next, Math.min(ids.length, currentDepth + 1));
        queue.push(next);
      }
    }
  };
  expand();
  for (const id of ids) {
    if (!depth.has(id)) {
      depth.set(id, 0);
      queue.push(id);
      expand();
    }
  }
  const explicit = new Map<string, number>();
  for (const node of nodes) {
    if (node.level !== undefined && Number.isFinite(node.level)) explicit.set(node.id, Math.max(0, Math.round(node.level)));
  }
  const layers = new Map<number, string[]>();
  for (const id of ids) {
    const level = explicit.get(id) ?? depth.get(id) ?? 0;
    if (!layers.has(level)) layers.set(level, []);
    layers.get(level)!.push(id);
  }
  const orderedDepths = [...layers.keys()].sort((a, b) => a - b);
  const maxDepth = Math.max(0, orderedDepths.length - 1);
  orderedDepths.forEach((level, row) => {
    const layer = layers.get(level) ?? [];
    layer.forEach((id, col) => {
      const x = ((col + 1) / (layer.length + 1)) * 76 + 12;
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
  predict?: string;
  hideLabels?: boolean;
}

export type DiagramParseResult =
  | { ok: true; spec: DiagramSpec }
  | { ok: false; error: string };

// ---------- Safe arithmetic expressions (no eval / dynamic code) ----------

type ExprFn = (scope: Record<string, number>) => number;

interface ExprToken {
  type: 'num' | 'id' | 'op' | 'eof';
  value: string;
}

const CONSTANTS: Record<string, number> = { pi: Math.PI, tau: Math.PI * 2, e: Math.E };

const FUNCTIONS: Record<string, { arity: number | 'variadic'; fn: (args: number[]) => number }> = {
  sqrt: { arity: 1, fn: ([x]) => Math.sqrt(x) },
  abs: { arity: 1, fn: ([x]) => Math.abs(x) },
  sin: { arity: 1, fn: ([x]) => Math.sin(x) },
  cos: { arity: 1, fn: ([x]) => Math.cos(x) },
  tan: { arity: 1, fn: ([x]) => Math.tan(x) },
  asin: { arity: 1, fn: ([x]) => Math.asin(x) },
  acos: { arity: 1, fn: ([x]) => Math.acos(x) },
  atan: { arity: 1, fn: ([x]) => Math.atan(x) },
  arcsin: { arity: 1, fn: ([x]) => Math.asin(x) },
  arccos: { arity: 1, fn: ([x]) => Math.acos(x) },
  arctan: { arity: 1, fn: ([x]) => Math.atan(x) },
  sind: { arity: 1, fn: ([x]) => Math.sin((x * Math.PI) / 180) },
  cosd: { arity: 1, fn: ([x]) => Math.cos((x * Math.PI) / 180) },
  tand: { arity: 1, fn: ([x]) => Math.tan((x * Math.PI) / 180) },
  floor: { arity: 1, fn: ([x]) => Math.floor(x) },
  ceil: { arity: 1, fn: ([x]) => Math.ceil(x) },
  round: { arity: 1, fn: ([x]) => Math.round(x) },
  ln: { arity: 1, fn: ([x]) => Math.log(x) },
  log: { arity: 1, fn: ([x]) => Math.log10(x) },
  exp: { arity: 1, fn: ([x]) => Math.exp(x) },
  sign: { arity: 1, fn: ([x]) => Math.sign(x) },
  pow: { arity: 2, fn: ([x, y]) => Math.pow(x, y) },
  min: { arity: 'variadic', fn: (args) => Math.min(...args) },
  max: { arity: 'variadic', fn: (args) => Math.max(...args) },
  clamp: { arity: 3, fn: ([x, lo, hi]) => Math.min(hi, Math.max(lo, x)) }
};

function tokenizeExpression(source: string): ExprToken[] {
  const tokens: ExprToken[] = [];
  let i = 0;
  const push = (type: ExprToken['type'], value: string) => {
    tokens.push({ type, value });
    if (tokens.length > MAX_EXPR_TOKENS) throw new Error('表达式过长');
  };
  while (i < source.length) {
    const ch = source[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(i));
    if (number) {
      push('num', number[0]);
      i += number[0].length;
      continue;
    }
    const ident = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i));
    if (ident) {
      push('id', ident[0]);
      i += ident[0].length;
      continue;
    }
    if ('+-*/^(),'.includes(ch)) {
      push('op', ch);
      i++;
      continue;
    }
    throw new Error('表达式包含不允许的字符');
  }
  push('eof', '');
  return tokens;
}

/** Compiles a restricted arithmetic expression (numbers, named params, fixed functions only). */
export function compileDiagramExpression(source: string, allowedVars: Iterable<string> = []): ExprFn {
  const expr = String(source ?? '').trim()
    .replace(/π/g, 'pi')
    .replace(/[×·]/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\*\*/g, '^');
  if (!expr) throw new Error('表达式为空');
  if (expr.length > MAX_EXPR_LENGTH) throw new Error('表达式过长');
  const vars = new Set(allowedVars);
  const tokens = tokenizeExpression(expr);
  let pos = 0;
  let depth = 0;
  let steps = 0;

  const peek = () => tokens[pos];
  const tick = () => {
    if (++steps > MAX_EXPR_TOKENS * 4) throw new Error('表达式过于复杂');
  };
  const expectOp = (value: string) => {
    const token = tokens[pos];
    if (!token || token.type !== 'op' || token.value !== value) throw new Error(`缺少 ${value}`);
    pos++;
  };
  const enter = () => {
    if (++depth > MAX_EXPR_DEPTH) throw new Error('表达式嵌套过深');
  };
  const leave = () => {
    depth--;
  };

  const parsePrimary = (): ExprFn => {
    tick();
    const token = peek();
    if (!token) throw new Error('表达式不完整');
    if (token.type === 'num') {
      pos++;
      const value = Number(token.value);
      if (!Number.isFinite(value)) throw new Error('数值无效');
      return () => value;
    }
    if (token.type === 'op' && token.value === '(') {
      pos++;
      enter();
      const inner = parseAdditive();
      leave();
      expectOp(')');
      return inner;
    }
    if (token.type === 'id') {
      pos++;
      const name = token.value;
      if (peek()?.type === 'op' && peek().value === '(') {
        pos++;
        const spec = FUNCTIONS[name];
        if (!spec) throw new Error(`不支持的函数 ${name}`);
        const args: ExprFn[] = [];
        if (!(peek()?.type === 'op' && peek().value === ')')) {
          for (;;) {
            args.push(parseAdditive());
            if (peek()?.type === 'op' && peek().value === ',') {
              pos++;
              continue;
            }
            break;
          }
        }
        expectOp(')');
        if (spec.arity !== 'variadic' && args.length !== spec.arity) throw new Error(`函数 ${name} 参数个数不对`);
        if (spec.arity === 'variadic' && args.length === 0) throw new Error(`函数 ${name} 缺少参数`);
        return (scope) => {
          const values = args.map((arg) => arg(scope));
          if (values.some((value) => !Number.isFinite(value))) return NaN;
          return spec.fn(values);
        };
      }
      if (Object.hasOwn(CONSTANTS, name)) {
        const value = CONSTANTS[name];
        return () => value;
      }
      if (!vars.has(name)) throw new Error(`未知变量 ${name}`);
      return (scope) => {
        const value = scope[name];
        return typeof value === 'number' ? value : NaN;
      };
    }
    throw new Error('表达式不完整');
  };

  const parsePower = (): ExprFn => {
    const base = parsePrimary();
    if (peek()?.type === 'op' && peek().value === '^') {
      pos++;
      enter();
      const exponent = parseUnary();
      leave();
      return (scope) => {
        const a = base(scope);
        const b = exponent(scope);
        return Number.isFinite(a) && Number.isFinite(b) ? Math.pow(a, b) : NaN;
      };
    }
    return base;
  };

  const parseUnary = (): ExprFn => {
    const token = peek();
    if (token?.type === 'op' && (token.value === '+' || token.value === '-')) {
      pos++;
      enter();
      const operand = parseUnary();
      leave();
      return token.value === '-' ? (scope) => -operand(scope) : operand;
    }
    return parsePower();
  };

  const parseMultiplicative = (): ExprFn => {
    let left = parseUnary();
    while (peek()?.type === 'op' && (peek().value === '*' || peek().value === '/')) {
      tick();
      const op = tokens[pos++].value;
      const right = parseUnary();
      const prev = left;
      left = op === '*'
        ? (scope) => prev(scope) * right(scope)
        : (scope) => prev(scope) / right(scope);
    }
    return left;
  };

  function parseAdditive(): ExprFn {
    let left = parseMultiplicative();
    while (peek()?.type === 'op' && (peek().value === '+' || peek().value === '-')) {
      tick();
      const op = tokens[pos++].value;
      const right = parseMultiplicative();
      const prev = left;
      left = op === '+'
        ? (scope) => prev(scope) + right(scope)
        : (scope) => prev(scope) - right(scope);
    }
    return left;
  }

  const fn = parseAdditive();
  if (peek().type !== 'eof') throw new Error('表达式有多余内容');
  return fn;
}

export function evaluateDiagramExpression(source: string, scope: Record<string, number> = {}): number {
  const fn = compileDiagramExpression(source, Object.keys(scope));
  const value = fn(scope);
  return Number.isFinite(value) ? value : NaN;
}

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
    fail(`${where} 包含不允许的属性 ${key}`);
  }
}

function checkRawLimits(raw: string): unknown {
  if (raw.length > DIAGRAM_MAX_CHARS) fail('图形数据超过大小限制');
  let value: unknown;
  try {
    value = JSON.parse(raw);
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
  if (/^[a-z]{3,20}$/.test(normalized)) return undefined;
  fail(`${where} 颜色不在允许列表`);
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

function readIdList(value: unknown, where: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > DIAGRAM_MAX_ELEMENTS) fail(`${where} 列表无效`);
  return value.map((item) => {
    if (typeof item !== 'string' || !ID_RE.test(item)) fail(`${where} 标识无效`);
    return item;
  });
}

function parseView(raw: unknown, type: 'plot' | 'graph'): DiagramView {
  if (raw === undefined) {
    return type === 'graph'
      ? { xMin: 0, xMax: 100, yMin: 0, yMax: 100 }
      : { xMin: -1, xMax: 1, yMin: -1, yMax: 1 };
  }
  if (!isPlainObject(raw)) fail('view 必须是对象');
  checkKeys(raw, ['xMin', 'xMax', 'yMin', 'yMax', 'xLabel', 'yLabel', 'grid', 'equalAspect'], 'view');
  const xMin = raw.xMin === undefined ? (type === 'graph' ? 0 : -1) : readNumberish(raw.xMin, 'view.xMin');
  const xMax = raw.xMax === undefined ? (type === 'graph' ? 100 : 1) : readNumberish(raw.xMax, 'view.xMax');
  const yMin = raw.yMin === undefined ? (type === 'graph' ? 0 : -1) : readNumberish(raw.yMin, 'view.yMin');
  const yMax = raw.yMax === undefined ? (type === 'graph' ? 100 : 1) : readNumberish(raw.yMax, 'view.yMax');
  if (!(xMin < xMax) || !(yMin < yMax)) fail('view 范围无效');
  if (xMax - xMin > 100000 || yMax - yMin > 100000) fail('view 范围过大');
  const view: DiagramView = { xMin, xMax, yMin, yMax };
  const xLabel = readStr(raw.xLabel, 'view.xLabel', 60);
  const yLabel = readStr(raw.yLabel, 'view.yLabel', 60);
  if (xLabel !== undefined) view.xLabel = xLabel;
  if (yLabel !== undefined) view.yLabel = yLabel;
  if (raw.grid !== undefined) view.grid = readBool(raw.grid, 'view.grid');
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
  if (!Array.isArray(raw) || raw.length > DIAGRAM_MAX_PARAMS) fail('params 数量超出限制');
  const params: DiagramParam[] = [];
  const ids = new Set<string>();
  raw.forEach((item, index) => {
    const where = `params[${index}]`;
    if (!isPlainObject(item)) fail(`${where} 必须是对象`);
    checkKeys(item, ['id', 'label', 'min', 'max', 'step', 'value', 'unit', 'interactive'], where);
    if (typeof item.id !== 'string' || !ID_RE.test(item.id)) fail(`${where}.id 无效`);
    if (Object.hasOwn(CONSTANTS, item.id) || Object.hasOwn(FUNCTIONS, item.id)) fail(`${where}.id 与内置名称冲突`);
    if (ids.has(item.id)) fail(`${where}.id 重复`);
    ids.add(item.id);
    const { min, max, value } = readParamRange(item, where);
    const parsedStep = item.step === undefined ? undefined : readParamNum(item.step);
    if (item.step !== undefined && parsedStep !== undefined && !(parsedStep > 0)) fail(`${where}.step 必须大于 0`);
    const step = parsedStep !== undefined && parsedStep > 0 ? parsedStep : undefined;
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
  });
  return params;
}

function parseElement(raw: unknown, index: number, vars: Set<string>, type: 'plot' | 'graph', view: DiagramView): DiagramElement {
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
    const baseProps = base(['x', 'y', 'hollow']);
    const point: DiagramPointElement = {
      kind: 'point',
      x: readExpr(raw.x, vars, `${where}.x`),
      y: readExpr(raw.y, vars, `${where}.y`),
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
      from: readPoint(raw.from, vars, `${where}.from`),
      to: readPoint(raw.to, vars, `${where}.to`)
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
    const baseProps = base(['expr', 'from', 'to', 'dashed', 'width']);
    if (typeof raw.expr !== 'string' || !raw.expr.trim() || raw.expr.length > MAX_EXPR_LENGTH) {
      fail(`${where}.expr 无效`);
    }
    const expr = stripEquationPrefix(raw.expr, 'y');
    const curveVars = new Set([...vars, 'x']);
    validateExpressionSyntax(expr, curveVars, `${where}.expr`);
    const curve: DiagramCurveElement = { kind: 'curve', expr, ...baseProps };
    if (raw.from !== undefined) curve.from = readExpr(raw.from, vars, `${where}.from`);
    if (raw.to !== undefined) curve.to = readExpr(raw.to, vars, `${where}.to`);
    if (raw.dashed !== undefined) curve.dashed = readBool(raw.dashed, `${where}.dashed`);
    const width = readWidth(raw.width, `${where}.width`);
    if (width !== undefined) curve.width = width;
    return curve;
  }
  if (kind === 'region') {
    const baseProps = base(['points', 'between', 'betweenY', 'fill', 'opacity']);
    const region: DiagramRegionElement = { kind: 'region', ...baseProps };
    const modes = [raw.points !== undefined, raw.between !== undefined, raw.betweenY !== undefined].filter(Boolean).length;
    if (modes !== 1) fail(`${where} 需要且只能提供 points、between、betweenY 之一`);
    if (raw.points !== undefined) {
      if (!Array.isArray(raw.points) || raw.points.length < 3 || raw.points.length > DIAGRAM_MAX_REGION_POINTS) {
        fail(`${where}.points 数量无效`);
      }
      region.points = raw.points.map((point, i) => readPoint(point, vars, `${where}.points[${i}]`));
    } else if (raw.between !== undefined) {
      if (!isPlainObject(raw.between)) fail(`${where}.between 必须是对象`);
      checkKeys(raw.between, ['top', 'bottom', 'from', 'to'], `${where}.between`);
      const top = typeof raw.between.top === 'number' ? String(raw.between.top) : raw.between.top;
      const bottom = typeof raw.between.bottom === 'number' ? String(raw.between.bottom) : raw.between.bottom;
      if (typeof top !== 'string' || typeof bottom !== 'string') fail(`${where}.between 无效`);
      const regionVars = new Set([...vars, 'x']);
      validateExpressionSyntax(top, regionVars, `${where}.between.top`);
      validateExpressionSyntax(bottom, regionVars, `${where}.between.bottom`);
      region.between = {
        top: top.trim(),
        bottom: bottom.trim(),
        from: raw.between.from === undefined ? view.xMin : readExpr(raw.between.from, vars, `${where}.between.from`),
        to: raw.between.to === undefined ? view.xMax : readExpr(raw.between.to, vars, `${where}.between.to`)
      };
    } else if (raw.betweenY !== undefined) {
      if (!isPlainObject(raw.betweenY)) fail(`${where}.betweenY 必须是对象`);
      checkKeys(raw.betweenY, ['left', 'right', 'from', 'to'], `${where}.betweenY`);
      const left = typeof raw.betweenY.left === 'number' ? String(raw.betweenY.left) : raw.betweenY.left;
      const right = typeof raw.betweenY.right === 'number' ? String(raw.betweenY.right) : raw.betweenY.right;
      if (typeof left !== 'string' || typeof right !== 'string') fail(`${where}.betweenY 无效`);
      const regionVars = new Set([...vars, 'y']);
      validateExpressionSyntax(left, regionVars, `${where}.betweenY.left`);
      validateExpressionSyntax(right, regionVars, `${where}.betweenY.right`);
      region.betweenY = {
        left: left.trim(),
        right: right.trim(),
        from: raw.betweenY.from === undefined ? view.yMin : readExpr(raw.betweenY.from, vars, `${where}.betweenY.from`),
        to: raw.betweenY.to === undefined ? view.yMax : readExpr(raw.betweenY.to, vars, `${where}.betweenY.to`)
      };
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
      from: readPoint(raw.from, vars, `${where}.from`),
      to: readPoint(raw.to, vars, `${where}.to`),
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
    const baseProps = base(['expr', 'at', 'from', 'to', 'tangent', 'dashed', 'width']);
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
    if (raw.from !== undefined) trace.from = readExpr(raw.from, vars, `${where}.from`);
    if (raw.to !== undefined) trace.to = readExpr(raw.to, vars, `${where}.to`);
    if (raw.tangent !== undefined) trace.tangent = readBool(raw.tangent, `${where}.tangent`);
    if (raw.dashed !== undefined) trace.dashed = readBool(raw.dashed, `${where}.dashed`);
    const width = readWidth(raw.width, `${where}.width`);
    if (width !== undefined) trace.width = width;
    return trace;
  }
  fail(`${where}.kind 不是支持的图元`);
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
      show.forEach((id) => { if (!ids.has(id)) fail(`${where}.show 引用了不存在的图元 ${id}`); });
      step.show = show;
    }
    const hide = readIdList(item.hide, `${where}.hide`);
    if (hide !== undefined) {
      hide.forEach((id) => { if (!ids.has(id)) fail(`${where}.hide 引用了不存在的图元 ${id}`); });
      step.hide = hide;
    }
    if (item.params !== undefined) {
      if (!isPlainObject(item.params)) fail(`${where}.params 必须是对象`);
      const values: Record<string, number> = {};
      for (const [key, value] of Object.entries(item.params)) {
        const param = paramById.get(key);
        if (!param) fail(`${where}.params 引用了不存在的参数 ${key}`);
        const num = readNumberish(value, `${where}.params.${key}`);
        // Keep step values usable even when the author gave a narrower slider range.
        param.min = Math.min(param.min, num);
        param.max = Math.max(param.max, num);
        values[key] = num;
      }
      step.params = values;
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

/** Parses and validates a versioned diagram JSON payload. Never throws. */
export function parseDiagramSpec(raw: string): DiagramParseResult {
  try {
    const value = checkRawLimits(String(raw ?? '').trim());
    if (!isPlainObject(value)) fail('图形数据必须是对象');
    checkKeys(value, ['version', 'type', 'title', 'caption', 'density', 'view', 'params', 'elements', 'steps', 'predict', 'hideLabels'], '图形');
    if (value.version !== undefined && Number(value.version) !== DIAGRAM_VERSION) fail('不支持的图形版本');
    const rawType = typeof value.type === 'string' ? value.type.trim().toLowerCase() : '';
    const inferredType = value.type === undefined && Array.isArray(value.elements) && value.elements.some((el) => isPlainObject(el) && (el.kind === 'node' || el.kind === 'edge'))
      ? 'graph'
      : value.type === undefined ? 'plot' : rawType;
    if (inferredType !== 'plot' && inferredType !== 'graph') fail('图形类型无效');
    const diagramType: 'plot' | 'graph' = inferredType;
    const title = readStr(value.title, 'title', 120);
    const view = parseView(value.view, diagramType);
    const params = parseParams(value.params);
    const paramIds = new Set(params.map((param) => param.id));
    const vars = new Set(paramIds);
    if (!Array.isArray(value.elements)) fail('缺少 elements 图元列表');
    if (value.elements.length > DIAGRAM_MAX_ELEMENTS) fail('图元数量超出限制');
    const elements: DiagramElement[] = [];
    const ids = new Set<string>();
    const nodeIds = new Set<string>();
    value.elements.forEach((item, index) => {
      const element = parseElement(item, index, vars, diagramType, view);
      if (element.id !== undefined) {
        if (ids.has(element.id)) fail(`图元标识 ${element.id} 重复`);
        ids.add(element.id);
        if (element.kind === 'node') nodeIds.add(element.id);
      }
      elements.push(element);
    });
    if (diagramType === 'graph') {
      for (const element of elements) {
        if (element.kind === 'edge' && (!nodeIds.has(element.from) || !nodeIds.has(element.to))) {
          fail('边引用了不存在的节点');
        }
      }
    }
    const steps = parseSteps(value.steps, ids, params);
    const spec: DiagramSpec = {
      version: DIAGRAM_VERSION,
      type: diagramType,
      view,
      params,
      elements,
      steps
    };
    if (title !== undefined) spec.title = title;
    if (value.caption !== undefined) spec.caption = readTextTemplate(value.caption, vars, 'caption');
    if (value.density !== undefined) {
      const density = typeof value.density === 'string' ? value.density.trim().toLowerCase() : '';
      if (density !== 'clean' && density !== 'detailed') fail('density 只能是 clean 或 detailed');
      spec.density = density as DiagramDensity;
    }
    const predict = readStr(value.predict, 'predict', 160);
    if (predict !== undefined) spec.predict = predict;
    if (value.hideLabels !== undefined) spec.hideLabels = readBool(value.hideLabels, 'hideLabels');
    return { ok: true, spec };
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
只输出一个 \`\`\`${DIAGRAM_FENCE} 代码块，内容是 version 1 的 JSON；不要输出 HTML、SVG、脚本、事件属性或任何外链。含可变参数的几何关系请放进 params 做成滑块，并在 label 中用 {表达式} 插值；区域换序或算法过程用 steps 分步展示。density 默认 "clean"（隐藏刻度数字与多余标注），确有读数必要时才写 "detailed"。
示例：
\`\`\`${DIAGRAM_FENCE}
${DIAGRAM_FORMAT_EXAMPLE}
\`\`\`
字段：version(1)、type("plot"|"graph")、title?、caption?、density?("clean"|"detailed")、view{xMin,xMax,yMin,yMax,xLabel?,yLabel?,grid?,equalAspect?}、params[{id,label,min,max,step?,value,unit?,interactive?}]、elements、steps[{label,detail?,show?,hide?,params?,hideLabels?,duration?,autoplay?}]、predict?、hideLabels?。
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
