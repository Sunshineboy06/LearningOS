// Safe, versioned declarative 3D scene specs. The AI writes a `lo-scene3d` JSON fence;
// this module validates every field before local projection (Canvas 2D or static SVG).
// No scripts, eval, HTML, external resources or 3D library dependencies.

import {
  cleanDiagramLabel,
  compileDiagramExpression,
  evaluateDiagramExpression,
  formatDiagramNumber,
  interpolateDiagramText,
  type DiagramColor,
  type DiagramDensity,
  type DiagramParam
} from './diagram';

export const SCENE3D_FENCE = 'lo-scene3d';
export const SCENE3D_VERSION = 1;
export const SCENE3D_MAX_CHARS = 24000;
export const SCENE3D_MAX_ELEMENTS = 60;
export const SCENE3D_MAX_PARAMS = 6;
export const SCENE3D_MAX_STEPS = 20;
const MAX_NUMBER = 1_000_000;
const MAX_STRING = 300;
const MAX_EXPR_LENGTH = 160;
const MAX_JSON_DEPTH = 12;
const MAX_JSON_NODES = 5000;
const ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,23}$/;

export type NumExpr = number | string;
export type Vec3Expr = [NumExpr, NumExpr, NumExpr];
export type Scene3DColor = DiagramColor;

export interface Scene3DCamera {
  /** Degrees around the vertical z axis. */
  yaw: number;
  /** Elevation in degrees above the horizontal plane. */
  pitch: number;
  zoom: number;
}

export interface Scene3DViewPreset {
  label?: string;
  yaw: number;
  pitch: number;
  zoom?: number;
}

export interface Scene3DStep {
  label: string;
  detail?: string;
  show?: string[];
  hide?: string[];
  params?: Record<string, number>;
  camera?: Partial<Scene3DCamera>;
  duration?: number;
  autoplay?: boolean;
}

interface Scene3DElementBase {
  id?: string;
  label?: string;
  color?: Scene3DColor;
}

export interface Scene3DPointElement extends Scene3DElementBase {
  kind: 'point';
  at: Vec3Expr;
  size?: number;
}

export interface Scene3DLineElement extends Scene3DElementBase {
  kind: 'line';
  from: Vec3Expr;
  to: Vec3Expr;
  dashed?: boolean;
  width?: number;
  arrow?: boolean | 'both';
}

export interface Scene3DVectorElement extends Scene3DElementBase {
  kind: 'vector';
  from: Vec3Expr;
  to: Vec3Expr;
  showComponents?: boolean;
  dashed?: boolean;
  width?: number;
}

export interface Scene3DCurveElement extends Scene3DElementBase {
  kind: 'curve';
  points?: Vec3Expr[];
  expr?: { x: string; y: string; z: string };
  from?: NumExpr;
  to?: NumExpr;
  dashed?: boolean;
  width?: number;
  /** Draw an arrowhead at the curve end to show orientation (line integrals). */
  arrow?: boolean;
}

export type Scene3DPlanarShape = 'rect' | 'disk';

export interface Scene3DSurfaceElement extends Scene3DElementBase {
  kind: 'surface';
  expr: string;
  xFrom?: NumExpr;
  xTo?: NumExpr;
  yFrom?: NumExpr;
  yTo?: NumExpr;
  resolution?: number;
  opacity?: number;
  mode?: 'solid' | 'wireframe' | 'both';
  /** Use the inscribed disk of the x/y range instead of the whole rectangle. */
  shape?: Scene3DPlanarShape;
  /** Draw normal arrows for the chosen side of a surface integral. */
  orientation?: 'up' | 'down';
}

export interface Scene3DPlaneElement extends Scene3DElementBase {
  kind: 'plane';
  z: NumExpr;
  xFrom?: NumExpr;
  xTo?: NumExpr;
  yFrom?: NumExpr;
  yTo?: NumExpr;
  opacity?: number;
  mode?: 'solid' | 'wireframe' | 'both';
  /** Use the inscribed disk of the x/y range instead of the whole rectangle. */
  shape?: Scene3DPlanarShape;
}

export interface Scene3DSphereElement extends Scene3DElementBase {
  kind: 'sphere';
  center: Vec3Expr;
  r: NumExpr;
  opacity?: number;
  mode?: 'solid' | 'wireframe' | 'both';
  segments?: number;
}

export interface Scene3DCylinderElement extends Scene3DElementBase {
  kind: 'cylinder';
  cx: NumExpr;
  cy: NumExpr;
  z0: NumExpr;
  z1: NumExpr;
  r: NumExpr;
  opacity?: number;
  mode?: 'solid' | 'wireframe' | 'both';
  segments?: number;
}

export interface Scene3DConeElement extends Scene3DElementBase {
  kind: 'cone';
  cx: NumExpr;
  cy: NumExpr;
  baseZ: NumExpr;
  apexZ: NumExpr;
  r: NumExpr;
  opacity?: number;
  mode?: 'solid' | 'wireframe' | 'both';
  segments?: number;
}

export interface Scene3DBoxElement extends Scene3DElementBase {
  kind: 'box';
  corner: Vec3Expr;
  width: NumExpr;
  depth: NumExpr;
  height: NumExpr;
  opacity?: number;
  mode?: 'solid' | 'wireframe' | 'both';
}

export interface Scene3DFaceElement extends Scene3DElementBase {
  kind: 'face';
  points: Vec3Expr[];
  opacity?: number;
}

export interface Scene3DLabelElement extends Scene3DElementBase {
  kind: 'label';
  at: Vec3Expr;
  text: string;
}

export type Scene3DElement =
  | Scene3DPointElement
  | Scene3DLineElement
  | Scene3DVectorElement
  | Scene3DCurveElement
  | Scene3DSurfaceElement
  | Scene3DPlaneElement
  | Scene3DSphereElement
  | Scene3DCylinderElement
  | Scene3DConeElement
  | Scene3DBoxElement
  | Scene3DFaceElement
  | Scene3DLabelElement;

export interface Scene3DSpec {
  version: 1;
  title?: string;
  caption?: string;
  predict?: string;
  density?: DiagramDensity;
  axes?: boolean;
  camera?: Partial<Scene3DCamera>;
  views?: Scene3DViewPreset[];
  params: DiagramParam[];
  elements: Scene3DElement[];
  steps: Scene3DStep[];
}

export type Scene3DParseResult =
  | { ok: true; spec: Scene3DSpec }
  | { ok: false; error: string };

class Scene3DError extends Error {}
function fail(message: string): never { throw new Scene3DError(message); }
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
function checkKeys(value: Record<string, unknown>, allowed: string[], where: string): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail(`${where} 包含不允许的属性 ${key}`);
  }
}
function readNum(value: unknown, where: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > MAX_NUMBER) fail(`${where} 必须是有限数值`);
  return value;
}
function readBool(value: unknown, where: string): boolean {
  if (typeof value !== 'boolean') fail(`${where} 必须是布尔值`);
  return value;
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
const COLOR_NAMES = new Set<Scene3DColor>(['accent', 'blue', 'green', 'red', 'orange', 'purple', 'gray']);
function readColor(value: unknown, where: string): Scene3DColor | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !COLOR_NAMES.has(value as Scene3DColor)) fail(`${where} 颜色不在允许列表`);
  return value as Scene3DColor;
}
function readId(value: unknown, where: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !ID_RE.test(value)) fail(`${where} 标识无效`);
  return value;
}
function readWidth(value: unknown, where: string): number | undefined {
  if (value === undefined) return undefined;
  const num = readNum(value, where);
  if (num < 0.5 || num > 6) fail(`${where} 超出范围`);
  return num;
}
function readOpacity(value: unknown, where: string): number | undefined {
  if (value === undefined) return undefined;
  const num = readNum(value, where);
  if (num < 0 || num > 1) fail(`${where} 超出范围`);
  return num;
}
function readMode(value: unknown, where: string): 'solid' | 'wireframe' | 'both' | undefined {
  if (value === undefined) return undefined;
  if (value !== 'solid' && value !== 'wireframe' && value !== 'both') fail(`${where} 只能是 solid/wireframe/both`);
  return value;
}
function readPlanarShape(value: unknown, where: string): Scene3DPlanarShape | undefined {
  if (value === undefined) return undefined;
  if (value !== 'rect' && value !== 'disk') fail(`${where} 只能是 rect/disk`);
  return value;
}
function readSegments(value: unknown, where: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 6 || value > 24) fail(`${where} 需为 6–24 的整数`);
  return value;
}
function validateExpr(expr: string, vars: Set<string>, where: string): void {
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
  validateExpr(expr, vars, where);
  return expr;
}
function readVec3(value: unknown, vars: Set<string>, where: string): Vec3Expr {
  if (!Array.isArray(value) || value.length !== 3) fail(`${where} 必须是 [x, y, z]`);
  return [readExpr(value[0], vars, where), readExpr(value[1], vars, where), readExpr(value[2], vars, where)];
}
function readTextTemplate(value: unknown, vars: Set<string>, where: string, required = false, max = 240): string {
  const text = readStr(value, where, max, required) ?? '';
  for (const match of text.matchAll(/\{([^{}]*)\}/g)) {
    const expr = match[1].trim();
    if (!expr) fail(`${where} 的插值表达式为空`);
    validateExpr(expr, vars, where);
  }
  return text;
}
function readIdList(value: unknown, where: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > SCENE3D_MAX_ELEMENTS) fail(`${where} 列表无效`);
  return value.map((item) => {
    if (typeof item !== 'string' || !ID_RE.test(item)) fail(`${where} 标识无效`);
    return item;
  });
}
function checkRawLimits(raw: string): unknown {
  if (raw.length > SCENE3D_MAX_CHARS) fail('三维场景数据超过大小限制');
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    fail('三维场景数据不是合法的 JSON');
  }
  let nodes = 0;
  const visit = (node: unknown, depth: number) => {
    if (++nodes > MAX_JSON_NODES) fail('三维场景数据过于复杂');
    if (depth > MAX_JSON_DEPTH) fail('三维场景数据嵌套过深');
    if (typeof node === 'string' && node.length > MAX_STRING * 10) fail('三维场景文字过长');
    if (Array.isArray(node)) node.forEach((item) => visit(item, depth + 1));
    else if (isPlainObject(node)) Object.values(node).forEach((item) => visit(item, depth + 1));
  };
  visit(value, 0);
  return value;
}
function readParamNum(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= MAX_NUMBER) return value;
  if (typeof value !== 'string') return undefined;
  const text = value.trim().replace(/π/g, 'pi').replace(/×/g, '*').replace(/÷/g, '/');
  if (!text || text.length > 160) return undefined;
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
  if (!Array.isArray(raw) || raw.length > SCENE3D_MAX_PARAMS) fail('params 数量超出限制');
  const params: DiagramParam[] = [];
  const ids = new Set<string>();
  raw.forEach((item, index) => {
    const where = `params[${index}]`;
    if (!isPlainObject(item)) fail(`${where} 必须是对象`);
    checkKeys(item, ['id', 'label', 'min', 'max', 'step', 'value', 'unit', 'interactive'], where);
    if (typeof item.id !== 'string' || !ID_RE.test(item.id)) fail(`${where}.id 无效`);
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
function parseCamera(raw: unknown, where: string): Partial<Scene3DCamera> | undefined {
  if (raw === undefined) return undefined;
  if (!isPlainObject(raw)) fail(`${where} 必须是对象`);
  checkKeys(raw, ['yaw', 'pitch', 'zoom'], where);
  const camera: Partial<Scene3DCamera> = {};
  if (raw.yaw !== undefined) {
    const yaw = readNum(raw.yaw, `${where}.yaw`);
    if (yaw < -360 || yaw > 360) fail(`${where}.yaw 超出范围`);
    camera.yaw = yaw;
  }
  if (raw.pitch !== undefined) {
    const pitch = readNum(raw.pitch, `${where}.pitch`);
    if (pitch < -85 || pitch > 85) fail(`${where}.pitch 需在 -85–85 度之间`);
    camera.pitch = pitch;
  }
  if (raw.zoom !== undefined) {
    const zoom = readNum(raw.zoom, `${where}.zoom`);
    if (zoom < 0.3 || zoom > 4) fail(`${where}.zoom 需在 0.3–4 之间`);
    camera.zoom = zoom;
  }
  return camera;
}
function parseParameterizedElement(raw: unknown, index: number, vars: Set<string>): Scene3DElement {
  const where = `elements[${index}]`;
  if (!isPlainObject(raw)) fail(`${where} 必须是对象`);
  const kind = raw.kind;
  if (typeof kind !== 'string') fail(`${where}.kind 无效`);
  const id = readId(raw.id, `${where}.id`);
  const color = readColor(raw.color, `${where}.color`);
  const base = (allowed: string[]): Scene3DElementBase => {
    checkKeys(raw, ['kind', 'id', 'label', 'color', ...allowed], where);
    const b: Scene3DElementBase = {};
    if (id !== undefined) b.id = id;
    if (raw.label !== undefined) b.label = readTextTemplate(raw.label, vars, `${where}.label`, false, 120);
    if (color !== undefined) b.color = color;
    return b;
  };
  if (kind === 'point') {
    const b = base(['at', 'size']);
    const point: Scene3DPointElement = { kind: 'point', at: readVec3(raw.at, vars, `${where}.at`), ...b };
    if (raw.size !== undefined) {
      const size = readNum(raw.size, `${where}.size`);
      if (size < 1 || size > 12) fail(`${where}.size 需在 1–12 之间`);
      point.size = size;
    }
    return point;
  }
  if (kind === 'line' || kind === 'arrow') {
    const isArrow = kind === 'arrow';
    const b = base(isArrow ? ['from', 'to', 'dashed', 'width'] : ['from', 'to', 'dashed', 'width', 'arrow']);
    const line: Scene3DLineElement = {
      kind: 'line',
      from: readVec3(raw.from, vars, `${where}.from`),
      to: readVec3(raw.to, vars, `${where}.to`),
      ...b
    };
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
  if (kind === 'vector') {
    const b = base(['from', 'to', 'showComponents', 'dashed', 'width']);
    const vector: Scene3DVectorElement = {
      kind: 'vector',
      from: readVec3(raw.from, vars, `${where}.from`),
      to: readVec3(raw.to, vars, `${where}.to`),
      ...b
    };
    if (raw.showComponents !== undefined) vector.showComponents = readBool(raw.showComponents, `${where}.showComponents`);
    if (raw.dashed !== undefined) vector.dashed = readBool(raw.dashed, `${where}.dashed`);
    const width = readWidth(raw.width, `${where}.width`);
    if (width !== undefined) vector.width = width;
    return vector;
  }
  if (kind === 'curve') {
    const b = base(['points', 'expr', 'from', 'to', 'dashed', 'width', 'arrow']);
    const hasPoints = raw.points !== undefined;
    const hasExpr = raw.expr !== undefined;
    if (hasPoints === hasExpr) fail(`${where} 需要且只能提供 points 或 expr 之一`);
    const curve: Scene3DCurveElement = { kind: 'curve', ...b };
    if (hasPoints) {
      if (!Array.isArray(raw.points) || raw.points.length < 2 || raw.points.length > 300) fail(`${where}.points 数量无效`);
      curve.points = raw.points.map((point, i) => readVec3(point, vars, `${where}.points[${i}]`));
    } else {
      if (!isPlainObject(raw.expr)) fail(`${where}.expr 必须是 {x,y,z}`);
      checkKeys(raw.expr, ['x', 'y', 'z'], `${where}.expr`);
      const curveVars = new Set([...vars, 't']);
      const expr = { x: '', y: '', z: '' };
      for (const axis of ['x', 'y', 'z'] as const) {
        const value = raw.expr[axis];
        if (typeof value !== 'string' || !value.trim() || value.length > MAX_EXPR_LENGTH) fail(`${where}.expr.${axis} 无效`);
        validateExpr(value.trim(), curveVars, `${where}.expr.${axis}`);
        expr[axis] = value.trim();
      }
      curve.expr = expr;
      if (raw.from !== undefined) curve.from = readExpr(raw.from, vars, `${where}.from`);
      if (raw.to !== undefined) curve.to = readExpr(raw.to, vars, `${where}.to`);
    }
    if (raw.dashed !== undefined) curve.dashed = readBool(raw.dashed, `${where}.dashed`);
    if (raw.arrow !== undefined) curve.arrow = readBool(raw.arrow, `${where}.arrow`);
    const width = readWidth(raw.width, `${where}.width`);
    if (width !== undefined) curve.width = width;
    return curve;
  }
  if (kind === 'surface') {
    const b = base(['expr', 'xFrom', 'xTo', 'yFrom', 'yTo', 'resolution', 'opacity', 'mode', 'orientation', 'shape']);
    if (typeof raw.expr !== 'string' || !raw.expr.trim() || raw.expr.length > MAX_EXPR_LENGTH) fail(`${where}.expr 无效`);
    validateExpr(raw.expr.trim(), new Set([...vars, 'x', 'y']), `${where}.expr`);
    const surface: Scene3DSurfaceElement = { kind: 'surface', expr: raw.expr.trim(), ...b };
    for (const key of ['xFrom', 'xTo', 'yFrom', 'yTo'] as const) {
      if (raw[key] !== undefined) surface[key] = readExpr(raw[key], vars, `${where}.${key}`);
    }
    if (raw.resolution !== undefined) {
      if (typeof raw.resolution !== 'number' || !Number.isInteger(raw.resolution) || raw.resolution < 4 || raw.resolution > 32) {
        fail(`${where}.resolution 需为 4–32 的整数`);
      }
      surface.resolution = raw.resolution;
    }
    const opacity = readOpacity(raw.opacity, `${where}.opacity`);
    if (opacity !== undefined) surface.opacity = opacity;
    const mode = readMode(raw.mode, `${where}.mode`);
    if (mode !== undefined) surface.mode = mode;
    if (raw.orientation !== undefined) {
      if (raw.orientation !== 'up' && raw.orientation !== 'down') fail(`${where}.orientation 只能是 up 或 down`);
      surface.orientation = raw.orientation;
    }
    const shape = readPlanarShape(raw.shape, `${where}.shape`);
    if (shape !== undefined) surface.shape = shape;
    return surface;
  }
  if (kind === 'plane') {
    const b = base(['z', 'xFrom', 'xTo', 'yFrom', 'yTo', 'opacity', 'mode', 'shape']);
    const plane: Scene3DPlaneElement = { kind: 'plane', z: readExpr(raw.z, vars, `${where}.z`), ...b };
    for (const key of ['xFrom', 'xTo', 'yFrom', 'yTo'] as const) {
      if (raw[key] !== undefined) plane[key] = readExpr(raw[key], vars, `${where}.${key}`);
    }
    const opacity = readOpacity(raw.opacity, `${where}.opacity`);
    if (opacity !== undefined) plane.opacity = opacity;
    const mode = readMode(raw.mode, `${where}.mode`);
    if (mode !== undefined) plane.mode = mode;
    const shape = readPlanarShape(raw.shape, `${where}.shape`);
    if (shape !== undefined) plane.shape = shape;
    return plane;
  }
  if (kind === 'sphere') {
    const b = base(['center', 'r', 'opacity', 'mode', 'segments']);
    const sphere: Scene3DSphereElement = {
      kind: 'sphere',
      center: readVec3(raw.center, vars, `${where}.center`),
      r: readExpr(raw.r, vars, `${where}.r`),
      ...b
    };
    const opacity = readOpacity(raw.opacity, `${where}.opacity`);
    if (opacity !== undefined) sphere.opacity = opacity;
    const mode = readMode(raw.mode, `${where}.mode`);
    if (mode !== undefined) sphere.mode = mode;
    const segments = readSegments(raw.segments, `${where}.segments`);
    if (segments !== undefined) sphere.segments = segments;
    return sphere;
  }
  if (kind === 'cylinder') {
    const b = base(['cx', 'cy', 'z0', 'z1', 'r', 'opacity', 'mode', 'segments']);
    const cylinder: Scene3DCylinderElement = {
      kind: 'cylinder',
      cx: readExpr(raw.cx, vars, `${where}.cx`),
      cy: readExpr(raw.cy, vars, `${where}.cy`),
      z0: readExpr(raw.z0, vars, `${where}.z0`),
      z1: readExpr(raw.z1, vars, `${where}.z1`),
      r: readExpr(raw.r, vars, `${where}.r`),
      ...b
    };
    const opacity = readOpacity(raw.opacity, `${where}.opacity`);
    if (opacity !== undefined) cylinder.opacity = opacity;
    const mode = readMode(raw.mode, `${where}.mode`);
    if (mode !== undefined) cylinder.mode = mode;
    const segments = readSegments(raw.segments, `${where}.segments`);
    if (segments !== undefined) cylinder.segments = segments;
    return cylinder;
  }
  if (kind === 'cone') {
    const b = base(['cx', 'cy', 'baseZ', 'apexZ', 'r', 'opacity', 'mode', 'segments']);
    const cone: Scene3DConeElement = {
      kind: 'cone',
      cx: readExpr(raw.cx, vars, `${where}.cx`),
      cy: readExpr(raw.cy, vars, `${where}.cy`),
      baseZ: readExpr(raw.baseZ, vars, `${where}.baseZ`),
      apexZ: readExpr(raw.apexZ, vars, `${where}.apexZ`),
      r: readExpr(raw.r, vars, `${where}.r`),
      ...b
    };
    const opacity = readOpacity(raw.opacity, `${where}.opacity`);
    if (opacity !== undefined) cone.opacity = opacity;
    const mode = readMode(raw.mode, `${where}.mode`);
    if (mode !== undefined) cone.mode = mode;
    const segments = readSegments(raw.segments, `${where}.segments`);
    if (segments !== undefined) cone.segments = segments;
    return cone;
  }
  if (kind === 'box') {
    const b = base(['corner', 'width', 'depth', 'height', 'opacity', 'mode']);
    const box: Scene3DBoxElement = {
      kind: 'box',
      corner: readVec3(raw.corner, vars, `${where}.corner`),
      width: readExpr(raw.width, vars, `${where}.width`),
      depth: readExpr(raw.depth, vars, `${where}.depth`),
      height: readExpr(raw.height, vars, `${where}.height`),
      ...b
    };
    const opacity = readOpacity(raw.opacity, `${where}.opacity`);
    if (opacity !== undefined) box.opacity = opacity;
    const mode = readMode(raw.mode, `${where}.mode`);
    if (mode !== undefined) box.mode = mode;
    return box;
  }
  if (kind === 'face') {
    const b = base(['points', 'opacity']);
    if (!Array.isArray(raw.points) || raw.points.length < 3 || raw.points.length > 80) fail(`${where}.points 数量无效`);
    const face: Scene3DFaceElement = {
      kind: 'face',
      points: raw.points.map((point, i) => readVec3(point, vars, `${where}.points[${i}]`)),
      ...b
    };
    const opacity = readOpacity(raw.opacity, `${where}.opacity`);
    if (opacity !== undefined) face.opacity = opacity;
    return face;
  }
  if (kind === 'label') {
    const b = base(['at', 'text']);
    const text = readTextTemplate(raw.text, vars, `${where}.text`, true, 120);
    return { kind: 'label', at: readVec3(raw.at, vars, `${where}.at`), text, ...b };
  }
  fail(`${where}.kind 不是支持的三维图元`);
}

function parseSteps(raw: unknown, ids: Set<string>, params: DiagramParam[]): Scene3DStep[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > SCENE3D_MAX_STEPS) fail('steps 数量超出限制');
  const paramById = new Map(params.map((param) => [param.id, param]));
  return raw.map((item, index) => {
    const where = `steps[${index}]`;
    if (!isPlainObject(item)) fail(`${where} 必须是对象`);
    checkKeys(item, ['label', 'detail', 'show', 'hide', 'params', 'camera', 'duration', 'autoplay'], where);
    const step: Scene3DStep = { label: readStr(item.label, `${where}.label`, 160, true) as string };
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
        const num = readNum(value, `${where}.params.${key}`);
        param.min = Math.min(param.min, num);
        param.max = Math.max(param.max, num);
        values[key] = num;
      }
      step.params = values;
    }
    const camera = parseCamera(item.camera, `${where}.camera`);
    if (camera !== undefined) step.camera = camera;
    if (item.duration !== undefined) {
      const duration = readNum(item.duration, `${where}.duration`);
      if (duration < 100 || duration > 12000) fail(`${where}.duration 需在 100–12000 毫秒之间`);
      step.duration = duration;
    }
    if (item.autoplay !== undefined) step.autoplay = readBool(item.autoplay, `${where}.autoplay`);
    return step;
  });
}

export function parseScene3DSpec(raw: string): Scene3DParseResult {
  try {
    const value = checkRawLimits(String(raw ?? '').trim());
    if (!isPlainObject(value)) fail('三维场景数据必须是对象');
    checkKeys(value, ['version', 'title', 'caption', 'predict', 'density', 'axes', 'camera', 'views', 'params', 'elements', 'steps'], '三维场景');
    if (value.version !== SCENE3D_VERSION) fail('不支持的三维场景版本');
    const title = readStr(value.title, 'title', 120);
    const params = parseParams(value.params);
    const vars = new Set(params.map((param) => param.id));
    const caption = value.caption === undefined ? undefined : readTextTemplate(value.caption, vars, 'caption', false, 240);
    const predict = value.predict === undefined ? undefined : readTextTemplate(value.predict, vars, 'predict', false, 160);
    let density: DiagramDensity | undefined;
    if (value.density !== undefined) {
      if (value.density !== 'clean' && value.density !== 'detailed') fail('density 只能是 clean 或 detailed');
      density = value.density;
    }
    if (!Array.isArray(value.elements)) fail('缺少 elements 图元列表');
    if (value.elements.length > SCENE3D_MAX_ELEMENTS) fail('图元数量超出限制');
    const elements: Scene3DElement[] = [];
    const ids = new Set<string>();
    value.elements.forEach((item, index) => {
      const element = parseParameterizedElement(item, index, vars);
      if (element.id !== undefined) {
        if (ids.has(element.id)) fail(`图元标识 ${element.id} 重复`);
        ids.add(element.id);
      }
      elements.push(element);
    });
    const steps = parseSteps(value.steps, ids, params);
    const camera = parseCamera(value.camera, 'camera');
    let views: Scene3DViewPreset[] | undefined;
    if (value.views !== undefined) {
      if (!Array.isArray(value.views) || value.views.length < 1 || value.views.length > 4) fail('views 数量需为 1–4');
      views = value.views.map((item, index) => {
        const where = `views[${index}]`;
        if (!isPlainObject(item)) fail(`${where} 必须是对象`);
        checkKeys(item, ['label', 'yaw', 'pitch', 'zoom'], where);
        const yaw = readNum(item.yaw, `${where}.yaw`);
        const pitch = readNum(item.pitch, `${where}.pitch`);
        if (yaw < -360 || yaw > 360) fail(`${where}.yaw 超出范围`);
        if (pitch < -85 || pitch > 85) fail(`${where}.pitch 需在 -85–85 度之间`);
        const view: Scene3DViewPreset = { yaw, pitch };
        const label = readStr(item.label, `${where}.label`, 24);
        if (label !== undefined) view.label = label;
        if (item.zoom !== undefined) {
          const zoom = readNum(item.zoom, `${where}.zoom`);
          if (zoom < 0.3 || zoom > 4) fail(`${where}.zoom 需在 0.3–4 之间`);
          view.zoom = zoom;
        }
        return view;
      });
    }
    const spec: Scene3DSpec = { version: SCENE3D_VERSION, params, elements, steps };
    if (title !== undefined) spec.title = title;
    if (caption !== undefined) spec.caption = caption;
    if (predict !== undefined) spec.predict = predict;
    if (density !== undefined) spec.density = density;
    if (value.axes !== undefined) spec.axes = readBool(value.axes, 'axes');
    if (camera !== undefined) spec.camera = camera;
    if (views !== undefined) spec.views = views;
    return { ok: true, spec };
  } catch (error) {
    if (error instanceof Scene3DError) return { ok: false, error: error.message };
    return { ok: false, error: '三维场景数据无效' };
  }
}

// ---------- Step state helpers ----------

export const DEFAULT_SCENE3D_CAMERA: Scene3DCamera = { yaw: -35, pitch: 25, zoom: 1 };

export function scene3DParamsForStep(spec: Scene3DSpec, stepIndex = 0): Record<string, number> {
  const values = Object.fromEntries(spec.params.map((param) => [param.id, param.value]));
  for (let i = 0; i <= stepIndex && i < spec.steps.length; i++) {
    const step = spec.steps[i];
    if (step.params) Object.assign(values, step.params);
  }
  return values;
}

export function scene3DVisibleIdsForStep(spec: Scene3DSpec, stepIndex = 0): Set<string> | null {
  const hasRules = spec.steps.some((step) => step.show?.length || step.hide?.length);
  if (!hasRules) return null;
  const ids = new Set<string>();
  for (const el of spec.elements) if (el.id) ids.add(el.id);
  for (let i = 0; i <= stepIndex && i < spec.steps.length; i++) {
    for (const id of spec.steps[i].hide ?? []) ids.delete(id);
    for (const id of spec.steps[i].show ?? []) ids.add(id);
  }
  return ids;
}

export function scene3DCameraForStep(spec: Scene3DSpec, stepIndex = 0): Scene3DCamera {
  const camera: Scene3DCamera = { ...DEFAULT_SCENE3D_CAMERA };
  if (spec.camera) Object.assign(camera, spec.camera);
  for (let i = 0; i <= stepIndex && i < spec.steps.length; i++) {
    if (spec.steps[i].camera) Object.assign(camera, spec.steps[i].camera);
  }
  return camera;
}

// ---------- Projection (pure math, shared by Canvas and static SVG) ----------

type Vec3 = [number, number, number];

interface WorldPolygon {
  points: Vec3[];
  color: string;
  opacity: number;
  stroke?: string;
  strokeWidth?: number;
  depthHint?: number;
}

interface WorldLine {
  points: Vec3[];
  color: string;
  width: number;
  dashed?: boolean;
  arrow?: boolean | 'both';
}

interface WorldPoint {
  at: Vec3;
  color: string;
  radius: number;
}

interface WorldLabel {
  at: Vec3;
  text: string;
  color?: string;
  priority: 'essential' | 'core' | 'aux';
  fixed?: boolean;
  offset?: [number, number];
}

export interface Scene3DProjectionOptions {
  width: number;
  height: number;
  params?: Record<string, number>;
  visibleIds?: ReadonlySet<string> | null;
  camera?: Partial<Scene3DCamera>;
  colors?: Partial<Record<Scene3DColor, string>>;
  showAllLabels?: boolean;
  showLabels?: boolean;
}

export interface Scene3DProjectedPolygon {
  points: Array<[number, number]>;
  depth: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
}

export interface Scene3DProjectedLine {
  points: Array<[number, number]>;
  depth: number;
  color: string;
  width: number;
  dashed?: boolean;
  arrow?: boolean | 'both';
}

export interface Scene3DProjectedPoint {
  x: number;
  y: number;
  depth: number;
  color: string;
  radius: number;
}

export interface Scene3DProjectedLabel {
  x: number;
  y: number;
  depth: number;
  text: string;
  color?: string;
  anchor: 'start' | 'middle' | 'end';
  size: number;
  weight: number;
  priority: 'essential' | 'core' | 'aux';
  fullText?: string;
}

export interface Scene3DProjection {
  polygons: Scene3DProjectedPolygon[];
  lines: Scene3DProjectedLine[];
  points: Scene3DProjectedPoint[];
  labels: Scene3DProjectedLabel[];
  totalCoreLabels: number;
  hiddenLabelCount: number;
  bounds: { min: Vec3; max: Vec3 };
  camera: Scene3DCamera;
}

const DEFAULT_COLORS: Record<Scene3DColor, string> = {
  accent: '#2f7d65',
  blue: '#3d7fb4',
  green: '#2f8a6b',
  red: '#c1584e',
  orange: '#cf8a2f',
  purple: '#7a5bb0',
  gray: '#6f7b89'
};

function parseHexColor(color: string): [number, number, number] | null {
  const match = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return null;
  const n = Number.parseInt(match[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixColor(color: string, target: [number, number, number], t: number): string {
  const rgb = parseHexColor(color);
  if (!rgb) return color;
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(rgb[0] + (target[0] - rgb[0]) * k);
  const g = Math.round(rgb[1] + (target[1] - rgb[1]) * k);
  const b = Math.round(rgb[2] + (target[2] - rgb[2]) * k);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function withColorAlpha(color: string, alpha: number): string {
  const rgb = parseHexColor(color);
  if (!rgb) return color;
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Math.max(0, Math.min(1, alpha)).toFixed(2)})`;
}

function darkenForText(color: string): string {
  return mixColor(color, [24, 32, 28], 0.22);
}

const SCENE3D_LIGHT: Vec3 = (() => {
  const raw: Vec3 = [-0.38, -0.52, 0.76];
  const len = Math.hypot(raw[0], raw[1], raw[2]) || 1;
  return [raw[0] / len, raw[1] / len, raw[2] / len];
})();

function shadeQuadColor(base: string, a: Vec3, b: Vec3, c: Vec3, d: Vec3): string {
  const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: Vec3 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
  const nx = u[1] * v[2] - u[2] * v[1];
  const ny = u[2] * v[0] - u[0] * v[2];
  const nz = u[0] * v[1] - u[1] * v[0];
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-9) return base;
  const diffuse = Math.abs((nx * SCENE3D_LIGHT[0] + ny * SCENE3D_LIGHT[1] + nz * SCENE3D_LIGHT[2]) / len);
  return mixColor(base, [255, 255, 255], 0.12 + 0.3 * diffuse);
}

export function projectScene3D(spec: Scene3DSpec, options: Scene3DProjectionOptions): Scene3DProjection {
  const W = Math.max(120, options.width);
  const H = Math.max(90, options.height);
  const colors = { ...DEFAULT_COLORS, ...(options.colors ?? {}) };
  const params = options.params ?? scene3DParamsForStep(spec, 0);
  const visible = options.visibleIds ?? null;
  const camera: Scene3DCamera = { ...scene3DCameraForStep(spec, 0), ...(options.camera ?? {}) };
  const expressionCache = new Map<string, (scope: Record<string, number>) => number>();
  const ev = (expr: NumExpr | string | undefined, extra: Record<string, number> = {}): number => {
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
  const text = (template: string): string =>
    interpolateDiagramText(template, (expr) => ev(expr));
  const evVec = (expr: Vec3Expr, extra: Record<string, number> = {}): Vec3 => [ev(expr[0], extra), ev(expr[1], extra), ev(expr[2], extra)];
  const finiteVec = (p: Vec3): boolean => p.every(Number.isFinite);

  const polygons: WorldPolygon[] = [];
  const lines: WorldLine[] = [];
  const points: WorldPoint[] = [];
  const labels: WorldLabel[] = [];
  const allPoints: Vec3[] = [];
  const track = (p: Vec3) => { if (finiteVec(p)) allPoints.push(p); };
  const colorOf = (el: Scene3DElementBase, fallback: Scene3DColor = 'accent') => colors[el.color ?? fallback];
  const centroid = (pts: Vec3[]): Vec3 => {
    const sum = pts.reduce<Vec3>((acc, p) => [acc[0] + p[0], acc[1] + p[1], acc[2] + p[2]], [0, 0, 0]);
    return [sum[0] / pts.length, sum[1] / pts.length, sum[2] / pts.length];
  };
  const addQuad = (
    a: Vec3, b: Vec3, c: Vec3, d: Vec3,
    fillColor: string, opacity: number, stroke?: string, mode: 'solid' | 'wireframe' | 'both' = 'solid'
  ) => {
    const quad: Vec3[] = [a, b, c, d];
    for (const p of quad) track(p);
    const fill = shadeQuadColor(fillColor, a, b, c, d);
    if (mode !== 'wireframe') {
      polygons.push({
        points: quad,
        color: fill,
        opacity,
        ...(mode === 'both' && stroke ? { stroke: withColorAlpha(stroke, 0.24), strokeWidth: 0.6 } : {})
      });
    } else if (stroke) {
      lines.push({ points: [...quad, a], color: withColorAlpha(stroke, 0.52), width: 0.7 });
    }
  };

  const isVisible = (el: Scene3DElement) => !el.id || visible === null || visible.has(el.id);

  for (const el of spec.elements) {
    if (!isVisible(el)) continue;
    const color = colorOf(el);
    if (el.kind === 'point') {
      const p = evVec(el.at);
      if (!finiteVec(p)) continue;
      track(p);
      points.push({ at: p, color, radius: el.size ?? 4 });
      if (el.label) labels.push({ at: p, text: text(el.label), color, priority: 'core', offset: [7, -6] });
      continue;
    }
    if (el.kind === 'line') {
      const a = evVec(el.from);
      const b = evVec(el.to);
      if (!finiteVec(a) || !finiteVec(b)) continue;
      track(a); track(b);
      const arrow = el.arrow === true ? true : el.arrow === 'both' ? 'both' : undefined;
      lines.push({ points: [a, b], color, width: el.width ?? 1.6, dashed: el.dashed, arrow });
      if (el.label) {
        const mid: Vec3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
        labels.push({ at: mid, text: text(el.label), color, priority: 'core', offset: [6, -6] });
      }
      continue;
    }
    if (el.kind === 'vector') {
      const a = evVec(el.from);
      const b = evVec(el.to);
      if (!finiteVec(a) || !finiteVec(b)) continue;
      track(a); track(b);
      if (el.showComponents) {
        const c1: Vec3 = [b[0], a[1], a[2]];
        const c2: Vec3 = [b[0], b[1], a[2]];
        lines.push({ points: [a, c1], color: colors.gray, width: 1, dashed: true });
        lines.push({ points: [c1, c2], color: colors.gray, width: 1, dashed: true });
        lines.push({ points: [c2, b], color: colors.gray, width: 1, dashed: true });
      }
      lines.push({ points: [a, b], color, width: el.width ?? 2, dashed: el.dashed, arrow: true });
      if (el.label) {
        const mid: Vec3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
        labels.push({ at: mid, text: text(el.label), color, priority: 'core', offset: [7, -7] });
      }
      continue;
    }
    if (el.kind === 'curve') {
      const curvePoints: Vec3[] = [];
      if (el.points) {
        for (const expr of el.points) {
          const p = evVec(expr);
          if (finiteVec(p)) curvePoints.push(p);
        }
      } else if (el.expr) {
        const from = el.from === undefined ? 0 : ev(el.from);
        const to = el.to === undefined ? 1 : ev(el.to);
        if (!Number.isFinite(from) || !Number.isFinite(to) || from === to) continue;
        const count = 64;
        for (let i = 0; i <= count; i++) {
          const t = from + ((to - from) * i) / count;
          const p: Vec3 = [ev(el.expr.x, { t }), ev(el.expr.y, { t }), ev(el.expr.z, { t })];
          if (finiteVec(p)) curvePoints.push(p);
        }
      }
      if (curvePoints.length < 2) continue;
      for (let i = 0; i < curvePoints.length - 1; i++) {
        const a = curvePoints[i];
        const b = curvePoints[i + 1];
        track(a); track(b);
        lines.push({ points: [a, b], color, width: el.width ?? 1.8, dashed: el.dashed, ...(el.arrow && i === curvePoints.length - 2 ? { arrow: true } : {}) });
      }
      const closedCurve = Math.hypot(
        curvePoints[0][0] - curvePoints[curvePoints.length - 1][0],
        curvePoints[0][1] - curvePoints[curvePoints.length - 1][1],
        curvePoints[0][2] - curvePoints[curvePoints.length - 1][2]
      ) < 1e-3;
      const curveLabelAt = closedCurve
        ? curvePoints[Math.floor((curvePoints.length - 1) * 0.75)]
        : curvePoints[Math.floor((curvePoints.length - 1) / 2)];
      if (el.label) labels.push({ at: curveLabelAt, text: text(el.label), color, priority: 'core', offset: closedCurve ? [8, 14] : [6, -6] });
      continue;
    }
    if (el.kind === 'face') {
      const pts = el.points.map((p) => evVec(p));
      if (pts.length < 3 || !pts.every(finiteVec)) continue;
      pts.forEach(track);
      polygons.push({ points: pts, color, opacity: el.opacity ?? 0.24, stroke: color, strokeWidth: 0.8 });
      if (el.label) labels.push({ at: centroid(pts), text: text(el.label), color, priority: 'core', offset: [0, 0] });
      continue;
    }
    if (el.kind === 'surface') {
      const xFrom = el.xFrom === undefined ? -2 : ev(el.xFrom);
      const xTo = el.xTo === undefined ? 2 : ev(el.xTo);
      const yFrom = el.yFrom === undefined ? -2 : ev(el.yFrom);
      const yTo = el.yTo === undefined ? 2 : ev(el.yTo);
      if (![xFrom, xTo, yFrom, yTo].every(Number.isFinite) || xTo <= xFrom || yTo <= yFrom) continue;
      const res = el.resolution ?? 14;
      const mode = el.mode ?? 'solid';
      const opacity = el.opacity ?? 0.5;
      const shape = el.shape ?? 'rect';
      const cx = (xFrom + xTo) / 2;
      const cy = (yFrom + yTo) / 2;
      const diskR = Math.min(xTo - xFrom, yTo - yFrom) / 2;
      const computed: Vec3[] = [];
      const quads: Vec3[][] = [];
      const pushQuad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3) => {
        computed.push(a, b, c, d);
        quads.push([a, b, c, d]);
      };
      const surfaceLines: Vec3[][] = [];
      let labelAt: Vec3 | null = null;

      if (shape === 'disk') {
        const segs = Math.max(24, Math.min(48, res * 2));
        const rings = Math.max(4, res);
        const ringPts: Vec3[][] = [];
        for (let i = 0; i <= rings; i++) {
          const rho = (i / rings) * diskR;
          const pts: Vec3[] = [];
          for (let j = 0; j < segs; j++) {
            const ang = (Math.PI * 2 * j) / segs;
            const x = cx + rho * Math.cos(ang);
            const y = cy + rho * Math.sin(ang);
            const z = ev(el.expr, { x, y });
            const p: Vec3 = [x, y, z];
            if (!finiteVec(p)) continue;
            track(p);
            pts.push(p);
          }
          ringPts.push(pts);
        }
        const ringComplete = ringPts.every((pts) => pts.length === segs);
        if (!ringComplete) continue;
        for (let i = 1; i <= rings; i++) {
          for (let j = 0; j < segs; j++) {
            const a = ringPts[i - 1][j];
            const b = ringPts[i][j];
            const c = ringPts[i][(j + 1) % segs];
            const d = ringPts[i - 1][(j + 1) % segs];
            pushQuad(a, b, c, d);
          }
        }
        const rim = ringPts[rings];
        if (mode !== 'wireframe') surfaceLines.push([...rim, rim[0]]);
        if (mode !== 'solid') {
          for (let i = 1; i <= rings; i += mode === 'wireframe' ? 1 : 2) surfaceLines.push(ringPts[i]);
          for (let j = 0; j < segs; j += Math.max(1, Math.floor(segs / 12))) {
            const spoke: Vec3[] = [];
            for (let i = 1; i <= rings; i++) spoke.push(ringPts[i][j]);
            surfaceLines.push(spoke);
          }
        }
        const lx = cx + 0.62 * diskR * Math.cos(-2.95);
        const ly = cy + 0.62 * diskR * Math.sin(-2.95);
        const lz = ev(el.expr, { x: lx, y: ly });
        const anchor: Vec3 = [lx, ly, lz];
        if (finiteVec(anchor)) labelAt = anchor;
      } else {
        const grid: Array<Array<Vec3 | null>> = [];
        for (let ix = 0; ix <= res; ix++) {
          const x = xFrom + ((xTo - xFrom) * ix) / res;
          const column: Array<Vec3 | null> = [];
          for (let iy = 0; iy <= res; iy++) {
            const y = yFrom + ((yTo - yFrom) * iy) / res;
            const z = ev(el.expr, { x, y });
            const p: Vec3 = [x, y, z];
            column.push(finiteVec(p) ? p : null);
            if (finiteVec(p)) track(p);
          }
          grid.push(column);
        }
        for (let ix = 0; ix < res; ix++) {
          for (let iy = 0; iy < res; iy++) {
            const a = grid[ix][iy];
            const b = grid[ix + 1][iy];
            const c = grid[ix + 1][iy + 1];
            const d = grid[ix][iy + 1];
            if (!a || !b || !c || !d) continue;
            pushQuad(a, b, c, d);
          }
        }
        if (mode !== 'wireframe') {
          const edges: Array<Array<Vec3 | null>> = [
            grid.map((column) => column[0]),
            grid.map((column) => column[res]),
            grid[0],
            grid[res]
          ];
          for (const edge of edges) {
            if (edge.length >= 2 && !edge.some((p) => !p)) surfaceLines.push(edge as Vec3[]);
          }
        }
        const anchor = grid[Math.floor(res * 0.22)][Math.floor(res * 0.22)];
        if (anchor) labelAt = anchor;
      }

      for (const quad of quads) {
        const [a, b, c, d] = quad;
        const fill = shadeQuadColor(color, a, b, c, d);
        if (mode !== 'wireframe') {
          polygons.push({
            points: quad,
            color: fill,
            opacity,
            ...(mode === 'both' && shape === 'rect' ? { stroke: withColorAlpha(color, 0.24), strokeWidth: 0.6 } : {})
          });
        } else if (shape === 'rect') {
          lines.push({ points: [...quad, a], color: withColorAlpha(color, 0.52), width: 0.7 });
        }
      }
      for (const linePoints of surfaceLines) {
        if (linePoints.length < 2) continue;
        const isRim = linePoints.length > 8 && linePoints[0] === linePoints[linePoints.length - 1];
        lines.push({
          points: linePoints,
          color: withColorAlpha(color, isRim || shape === 'rect' ? 0.82 : 0.34),
          width: isRim || shape === 'rect' ? 1.25 : 0.65
        });
      }
      if (el.orientation) {
        const gridN = spec.density === 'detailed' ? 3 : 2;
        const span = Math.min(xTo - xFrom, yTo - yFrom);
        const normalLen = span * (spec.density === 'detailed' ? 0.16 : 0.22);
        const h = span / 200;
        const normalColor = colors.purple;
        for (let i = 0; i < gridN; i++) {
          const u = (i + 0.5) / gridN;
          const x = xFrom + (xTo - xFrom) * u;
          for (let j = 0; j < gridN; j++) {
            const v = (j + 0.5) / gridN;
            const y = yFrom + (yTo - yFrom) * v;
            if (shape === 'disk' && (x - cx) ** 2 + (y - cy) ** 2 > diskR * diskR) continue;
            const z = ev(el.expr, { x, y });
            const fx = (ev(el.expr, { x: x + h, y }) - ev(el.expr, { x: x - h, y })) / (2 * h);
            const fy = (ev(el.expr, { x, y: y + h }) - ev(el.expr, { x, y: y - h })) / (2 * h);
            if (![z, fx, fy].every(Number.isFinite)) continue;
            const sign = el.orientation === 'up' ? 1 : -1;
            const n: Vec3 = [-fx * sign, -fy * sign, sign];
            const nLen = Math.hypot(n[0], n[1], n[2]) || 1;
            const from: Vec3 = [x, y, z];
            const to: Vec3 = [x + (n[0] / nLen) * normalLen, y + (n[1] / nLen) * normalLen, z + (n[2] / nLen) * normalLen];
            lines.push({ points: [from, to], color: normalColor, width: 1.7, arrow: true });
            track(to);
          }
        }
      }
      if (el.label && computed.length > 0) labels.push({ at: labelAt ?? centroid(computed), text: text(el.label), color, priority: 'core', offset: shape === 'disk' ? [8, 14] : [8, 12] });
      continue;
    }
    if (el.kind === 'plane') {
      const z = ev(el.z);
      const xFrom = el.xFrom === undefined ? -2 : ev(el.xFrom);
      const xTo = el.xTo === undefined ? 2 : ev(el.xTo);
      const yFrom = el.yFrom === undefined ? -2 : ev(el.yFrom);
      const yTo = el.yTo === undefined ? 2 : ev(el.yTo);
      if (![z, xFrom, xTo, yFrom, yTo].every(Number.isFinite) || xTo <= xFrom || yTo <= yFrom) continue;
      const mode = el.mode ?? 'solid';
      const opacity = el.opacity ?? 0.2;
      const shape = el.shape ?? 'rect';
      const cx = (xFrom + xTo) / 2;
      const cy = (yFrom + yTo) / 2;
      const diskR = Math.min(xTo - xFrom, yTo - yFrom) / 2;
      const fill = mixColor(color, [255, 255, 255], 0.22);
      if (shape === 'disk') {
        const segs = 48;
        const pts = Array.from({ length: segs }, (_, i) => {
          const ang = (Math.PI * 2 * i) / segs;
          return [cx + diskR * Math.cos(ang), cy + diskR * Math.sin(ang), z] as Vec3;
        });
        pts.forEach(track);
        if (mode !== 'wireframe') {
          polygons.push({
            points: pts,
            color: fill,
            opacity,
            ...(mode === 'both' ? { stroke: withColorAlpha(color, 0.24), strokeWidth: 0.6 } : {})
          });
        }
        lines.push({ points: [...pts, pts[0]], color: withColorAlpha(color, 0.72), width: 1.2 });
        if (el.label) labels.push({ at: [cx + 0.62 * diskR * Math.cos(-0.75), cy + 0.62 * diskR * Math.sin(-0.75), z], text: text(el.label), color, priority: 'core', offset: [8, -8] });
        continue;
      }
      const a: Vec3 = [xFrom, yFrom, z];
      const b: Vec3 = [xTo, yFrom, z];
      const c: Vec3 = [xTo, yTo, z];
      const d: Vec3 = [xFrom, yTo, z];
      if (mode !== 'wireframe') {
        polygons.push({
          points: [a, b, c, d],
          color: fill,
          opacity,
          ...(mode === 'both' ? { stroke: withColorAlpha(color, 0.24), strokeWidth: 0.6 } : {})
        });
      }
      lines.push({ points: [a, b, c, d, a], color: withColorAlpha(color, 0.72), width: 1.2 });
      if (el.label) labels.push({ at: [xFrom + (xTo - xFrom) * 0.78, yFrom + (yTo - yFrom) * 0.22, z], text: text(el.label), color, priority: 'core', offset: [8, -8] });
      continue;
    }
    if (el.kind === 'sphere') {
      const center = evVec(el.center);
      const r = ev(el.r);
      if (!finiteVec(center) || !Number.isFinite(r) || r <= 0) continue;
      const seg = el.segments ?? 14;
      const mode = el.mode ?? 'both';
      const opacity = el.opacity ?? 0.25;
      const pointAt = (theta: number, phi: number): Vec3 => [
        center[0] + r * Math.sin(theta) * Math.cos(phi),
        center[1] + r * Math.sin(theta) * Math.sin(phi),
        center[2] + r * Math.cos(theta)
      ];
      for (let i = 0; i < seg; i++) {
        const t0 = (Math.PI * i) / seg;
        const t1 = (Math.PI * (i + 1)) / seg;
        for (let j = 0; j < seg; j++) {
          const p0 = (Math.PI * 2 * j) / seg;
          const p1 = (Math.PI * 2 * (j + 1)) / seg;
          addQuad(pointAt(t0, p0), pointAt(t0, p1), pointAt(t1, p1), pointAt(t1, p0), color, opacity, color, mode);
        }
      }
      if (el.label) labels.push({ at: center, text: text(el.label), color, priority: 'core', offset: [6, -6] });
      continue;
    }
    if (el.kind === 'cylinder') {
      const cx = ev(el.cx), cy = ev(el.cy), z0 = ev(el.z0), z1 = ev(el.z1), r = ev(el.r);
      if (![cx, cy, z0, z1, r].every(Number.isFinite) || r <= 0 || z0 === z1) continue;
      const seg = el.segments ?? 16;
      const mode = el.mode ?? 'both';
      const opacity = el.opacity ?? 0.25;
      const ring = (z: number) => Array.from({ length: seg + 1 }, (_, i) => {
        const a = (Math.PI * 2 * i) / seg;
        return [cx + r * Math.cos(a), cy + r * Math.sin(a), z] as Vec3;
      });
      const bottom = ring(z0);
      const top = ring(z1);
      for (let i = 0; i < seg; i++) {
        addQuad(bottom[i], bottom[i + 1], top[i + 1], top[i], color, opacity, color, mode);
      }
      if (mode !== 'solid') {
        lines.push({ points: bottom, color, width: 0.9 });
        lines.push({ points: top, color, width: 0.9 });
      }
      if (el.label) labels.push({ at: [cx, cy, (z0 + z1) / 2], text: text(el.label), color, priority: 'core', offset: [6, -6] });
      continue;
    }
    if (el.kind === 'cone') {
      const cx = ev(el.cx), cy = ev(el.cy), baseZ = ev(el.baseZ), apexZ = ev(el.apexZ), r = ev(el.r);
      if (![cx, cy, baseZ, apexZ, r].every(Number.isFinite) || r <= 0 || baseZ === apexZ) continue;
      const seg = el.segments ?? 16;
      const mode = el.mode ?? 'both';
      const opacity = el.opacity ?? 0.25;
      const apex: Vec3 = [cx, cy, apexZ];
      const ring = Array.from({ length: seg + 1 }, (_, i) => {
        const a = (Math.PI * 2 * i) / seg;
        return [cx + r * Math.cos(a), cy + r * Math.sin(a), baseZ] as Vec3;
      });
      for (let i = 0; i < seg; i++) {
        const a = ring[i];
        const b = ring[i + 1];
        track(a); track(b); track(apex);
        if (mode !== 'wireframe') {
          polygons.push({ points: [a, b, apex], color, opacity });
        }
        if (mode !== 'solid') {
          lines.push({ points: [a, b], color, width: 0.9 });
          lines.push({ points: [apex, a], color, width: mode === 'wireframe' ? 0.8 : 0.7 });
        }
      }
      if (el.label) labels.push({ at: [cx, cy, (baseZ + apexZ) / 2], text: text(el.label), color, priority: 'core', offset: [6, -6] });
      continue;
    }
    if (el.kind === 'box') {
      const corner = evVec(el.corner);
      const w = ev(el.width), d = ev(el.depth), h = ev(el.height);
      if (!finiteVec(corner) || ![w, d, h].every(Number.isFinite) || w === 0 || d === 0 || h === 0) continue;
      const [x, y, z] = corner;
      const v: Vec3[] = [
        [x, y, z], [x + w, y, z], [x + w, y + d, z], [x, y + d, z],
        [x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]
      ];
      const faces = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
      const mode = el.mode ?? 'both';
      const opacity = el.opacity ?? 0.22;
      for (const face of faces) {
        addQuad(v[face[0]], v[face[1]], v[face[2]], v[face[3]], color, opacity, color, mode);
      }
      if (el.label) labels.push({ at: centroid(v), text: text(el.label), color, priority: 'core', offset: [6, -6] });
      continue;
    }
    if (el.kind === 'label') {
      const p = evVec(el.at);
      if (!finiteVec(p)) continue;
      track(p);
      labels.push({ at: p, text: text(el.text), color: el.color ? colors[el.color] : undefined, priority: 'core', offset: [4, -4] });
    }
  }

  // Bounds, including the origin so the axes stay meaningful.
  const showAxes = spec.axes !== false;
  if (allPoints.length === 0) {
    allPoints.push([-1, -1, -1], [1, 1, 1]);
  }
  let min: Vec3 = [Infinity, Infinity, Infinity];
  let max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of allPoints) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], p[i]);
      max[i] = Math.max(max[i], p[i]);
    }
  }
  if (showAxes) {
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], 0);
      max[i] = Math.max(max[i], 0);
    }
  }
  for (let i = 0; i < 3; i++) {
    if (!(max[i] > min[i])) {
      const pad = Math.max(1, Math.abs(min[i]) * 0.5);
      min[i] -= pad;
      max[i] += pad;
    } else {
      const pad = (max[i] - min[i]) * 0.06;
      min[i] -= pad;
      max[i] += pad;
    }
  }
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const radius = Math.max(
    Math.hypot(max[0] - center[0], max[1] - center[1], max[2] - center[2]),
    Math.hypot(max[0] - center[0], max[1] - center[1], center[2] - min[2]),
    Math.hypot(max[0] - center[0], center[1] - min[1], max[2] - center[2]),
    Math.hypot(center[0] - min[0], max[1] - center[1], max[2] - center[2])
  ) || 1;

  if (showAxes) {
    const axisColor = '#98a3b0';
    const axesList: Array<{ axis: 0 | 1 | 2; label: string; a: Vec3; b: Vec3 }> = [
      { axis: 0, label: 'x', a: [min[0], 0, 0], b: [max[0], 0, 0] },
      { axis: 1, label: 'y', a: [0, min[1], 0], b: [0, max[1], 0] },
      { axis: 2, label: 'z', a: [0, 0, min[2]], b: [0, 0, max[2]] }
    ];
    for (const item of axesList) {
      lines.push({ points: [item.a, item.b], color: axisColor, width: 1.05, arrow: true });
      const labelPos: Vec3 = [...item.b] as Vec3;
      labelPos[item.axis] += (max[item.axis] - min[item.axis]) * 0.04;
      labels.push({ at: labelPos, text: item.label, color: axisColor, priority: 'essential', fixed: true, offset: [4, -4] });
    }
  }

  const yaw = (camera.yaw * Math.PI) / 180;
  const pitch = (camera.pitch * Math.PI) / 180;
  const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
  const right: Vec3 = [cosY, sinY, 0];
  const up: Vec3 = [-sinY * sinP, cosY * sinP, cosP];
  const forward: Vec3 = [-sinY * cosP, cosY * cosP, -sinP];
  const scale = (Math.min(W, H) * 0.44 * camera.zoom) / radius;
  const cxScreen = W / 2;
  const cyScreen = H / 2;
  const project = (p: Vec3): { x: number; y: number; depth: number } => {
    const rx = p[0] - center[0];
    const ry = p[1] - center[1];
    const rz = p[2] - center[2];
    return {
      x: cxScreen + (rx * right[0] + ry * right[1] + rz * right[2]) * scale,
      y: cyScreen - (rx * up[0] + ry * up[1] + rz * up[2]) * scale,
      depth: rx * forward[0] + ry * forward[1] + rz * forward[2]
    };
  };

  const projectedPolygons: Scene3DProjectedPolygon[] = [];
  for (const poly of polygons) {
    const pts = poly.points.map(project);
    if (pts.length < 3 || pts.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) continue;
    projectedPolygons.push({
      points: pts.map((p) => [p.x, p.y] as [number, number]),
      depth: pts.reduce((sum, p) => sum + p.depth, 0) / pts.length,
      fill: poly.color,
      stroke: poly.stroke,
      strokeWidth: poly.strokeWidth,
      opacity: poly.opacity
    });
  }
  projectedPolygons.sort((a, b) => b.depth - a.depth);

  const projectedLines: Scene3DProjectedLine[] = [];
  for (const line of lines) {
    const pts = line.points.map(project).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    if (pts.length < 2) continue;
    projectedLines.push({
      points: pts.map((p) => [p.x, p.y] as [number, number]),
      depth: pts.reduce((sum, p) => sum + p.depth, 0) / pts.length,
      color: line.color,
      width: line.width,
      dashed: line.dashed,
      arrow: line.arrow
    });
  }
  projectedLines.sort((a, b) => b.depth - a.depth);

  const projectedPoints: Scene3DProjectedPoint[] = [];
  for (const point of points) {
    const p = project(point.at);
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    projectedPoints.push({ x: p.x, y: p.y, depth: p.depth, color: point.color, radius: point.radius });
  }
  projectedPoints.sort((a, b) => b.depth - a.depth);

  const projectedLabels: Scene3DProjectedLabel[] = [];
  for (const label of labels) {
    const p = project(label.at);
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    const display = cleanDiagramLabel(label.text, label.priority === 'essential' ? 8 : 16);
    projectedLabels.push({
      x: p.x + (label.offset?.[0] ?? 4),
      y: p.y + (label.offset?.[1] ?? -4),
      depth: p.depth,
      text: display,
      fullText: display !== label.text ? label.text : undefined,
      color: label.color ? darkenForText(label.color) : undefined,
      anchor: 'start',
      size: label.priority === 'essential' ? 11 : 11.5,
      weight: label.priority === 'essential' ? 650 : 600,
      priority: label.priority
    });
  }
  projectedLabels.sort((a, b) => b.depth - a.depth);

  const showLabels = options.showLabels !== false;
  const coreLabels = showLabels ? projectedLabels.filter((label) => label.priority === 'core') : [];
  const keepAll = spec.density === 'detailed' || options.showAllLabels;
  const allowedCore = keepAll ? coreLabels : coreLabels.slice(0, 6);
  const allowedCoreSet = new Set(allowedCore);
  const keptLabels = showLabels
    ? projectedLabels.filter((label) => label.priority === 'essential' || allowedCoreSet.has(label))
    : [];
  const hiddenLabelCount = coreLabels.length - allowedCore.length;

  return {
    polygons: projectedPolygons,
    lines: projectedLines,
    points: projectedPoints,
    labels: avoidSceneLabelOverlap(keptLabels, W, H),
    totalCoreLabels: coreLabels.length,
    hiddenLabelCount,
    bounds: { min: [...min] as Vec3, max: [...max] as Vec3 },
    camera
  };
}

function avoidSceneLabelOverlap(labels: Scene3DProjectedLabel[], W: number, H: number): Scene3DProjectedLabel[] {
  const boxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  const offsets: Array<[number, number]> = [
    [0, 0], [0, -14], [0, 14], [14, 0], [-14, 0],
    [16, -12], [-16, -12], [16, 12], [-16, 12],
    [0, -30], [0, 30], [28, -22], [-28, -22], [28, 22], [-28, 22],
    [0, -48], [0, 48], [56, -26], [-56, -26], [56, 26], [-56, 26], [84, 0], [-84, 0]
  ];
  return labels.map((label) => {
    const width = Math.max(label.size, Array.from(label.text).reduce((sum, ch) => sum + (/[\u2e80-\u9fff\uff00-\uffef]/.test(ch) ? label.size : label.size * 0.58), 0)) + 4;
    const height = label.size + 4;
    let best = { dx: 0, dy: 0, overlap: Infinity };
    for (const [dx, dy] of offsets) {
      const x = label.x + dx;
      const y = label.y + dy;
      const x1 = label.anchor === 'middle' ? x - width / 2 : label.anchor === 'end' ? x - width + 2 : x - 2;
      const box = { x1, y1: y - height + 1, x2: x1 + width, y2: y + 1 };
      if (box.x1 < 2 || box.y1 < 2 || box.x2 > W - 2 || box.y2 > H - 2) continue;
      const overlap = boxes.reduce((sum, item) => sum + (box.x1 < item.x2 + 2 && box.x2 + 2 > item.x1 && box.y1 < item.y2 + 2 && box.y2 + 2 > item.y1 ? 1 : 0), 0);
      if (overlap === 0) {
        best = { dx, dy, overlap: 0 };
        break;
      }
      if (overlap < best.overlap) best = { dx, dy, overlap };
    }
    const moved = { ...label, x: label.x + best.dx, y: label.y + best.dy };
    const x1 = moved.anchor === 'middle' ? moved.x - width / 2 : moved.anchor === 'end' ? moved.x - width + 2 : moved.x - 2;
    boxes.push({ x1, y1: moved.y - height + 1, x2: x1 + width, y2: moved.y + 1 });
    return moved;
  });
}

// ---------- Static SVG string (used for handouts/PDF; no scripts or external resources) ----------

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function arrowHeadPolygon(
  a: [number, number], b: [number, number], color: string
): string {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return '';
  const ux = dx / len, uy = dy / len;
  const size = 7;
  const p1: [number, number] = [b[0] - ux * size - uy * size * 0.45, b[1] - uy * size + ux * size * 0.45];
  const p2: [number, number] = [b[0] - ux * size + uy * size * 0.45, b[1] - uy * size - ux * size * 0.45];
  return `<polygon points="${b[0].toFixed(1)},${b[1].toFixed(1)} ${p1[0].toFixed(1)},${p1[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}" fill="${escapeXml(color)}" />`;
}

export function renderScene3DSvgString(spec: Scene3DSpec, options: Scene3DProjectionOptions & { background?: string } = { width: 520, height: 380 }): string {
  const width = options.width ?? 520;
  const height = options.height ?? 380;
  const projection = projectScene3D(spec, { ...options, width, height });
  const background = options.background ?? '#ffffff';
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(spec.title ?? '三维教学图')}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif">`);
  parts.push(`<rect x="0" y="0" width="${width}" height="${height}" rx="10" fill="${escapeXml(background)}" />`);
  for (const poly of projection.polygons) {
    const pts = poly.points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const fill = poly.fill ?? '#2f7d65';
    parts.push(`<polygon points="${pts}" fill="${escapeXml(fill)}" fill-opacity="${(poly.opacity ?? 0.3).toFixed(2)}"${poly.stroke ? ` stroke="${escapeXml(poly.stroke)}" stroke-width="${poly.strokeWidth ?? 0.8}"` : ''} />`);
  }
  for (const line of projection.lines) {
    const pts = line.points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    parts.push(`<polyline points="${pts}" fill="none" stroke="${escapeXml(line.color)}" stroke-width="${line.width.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"${line.dashed ? ' stroke-dasharray="5 4"' : ''} />`);
    if (line.arrow && line.points.length >= 2) {
      parts.push(arrowHeadPolygon(line.points[line.points.length - 2], line.points[line.points.length - 1], line.color));
      if (line.arrow === 'both') parts.push(arrowHeadPolygon(line.points[1], line.points[0], line.color));
    }
  }
  for (const point of projection.points) {
    parts.push(`<circle cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="${point.radius.toFixed(1)}" fill="${escapeXml(point.color)}" stroke="#ffffff" stroke-width="1.4" />`);
  }
  for (const label of projection.labels) {
    parts.push(`<text x="${label.x.toFixed(1)}" y="${label.y.toFixed(1)}" text-anchor="${label.anchor}" fill="${escapeXml(label.color ?? '#1d2420')}" stroke="#ffffff" stroke-width="3.2" stroke-linejoin="round" paint-order="stroke" font-size="${label.size}" font-weight="${label.weight}">${escapeXml(label.text)}</text>`);
  }
  parts.push('</svg>');
  return parts.join('');
}

export const SCENE3D_FORMAT_EXAMPLE = JSON.stringify({
  version: 1,
  title: '抛物面与平面围成的区域',
  caption: '蓝色旋转抛物面 z=x²+y² 与灰色平面 z=4 围成封闭区域，橙色圆是交线 r=2；可拖动旋转观察。',
  density: 'clean',
  camera: { yaw: -38, pitch: 24, zoom: 1 },
  views: [
    { label: '默认视角', yaw: -38, pitch: 24 },
    { label: '俯视投影', yaw: 0, pitch: 82 },
    { label: '正面', yaw: 0, pitch: 0 }
  ],
  elements: [
    { kind: 'surface', id: 'surface', expr: 'x^2 + y^2', xFrom: -2, xTo: 2, yFrom: -2, yTo: 2, resolution: 16, shape: 'disk', color: 'blue', opacity: 0.56, mode: 'solid', label: 'z=x²+y²' },
    { kind: 'plane', id: 'plane', z: 4, xFrom: -2, xTo: 2, yFrom: -2, yTo: 2, shape: 'disk', color: 'gray', opacity: 0.3, mode: 'solid', label: 'z=4' },
    { kind: 'curve', id: 'curve', expr: { x: '2*cos(t)', y: '2*sin(t)', z: '4' }, from: 0, to: '2*pi', color: 'orange', width: 2.4, label: '交线 r=2' }
  ],
  steps: [
    { label: '先看旋转抛物面 z=x²+y²', detail: '曲面在 xy 平面上方逐渐张开，最低点在原点。', hide: ['plane', 'curve'] },
    { label: '再看上方平面 z=4 与交线 r=2', detail: '平面把抛物面截成一个封闭区域，交线是半径 2 的圆。', show: ['plane', 'curve'], camera: { yaw: -38, pitch: 24, zoom: 1 } }
  ]
});

export const SCENE3D_PROMPT_GUIDE = `涉及三维空间、立体几何、三重积分区域、空间曲面/交线、切平面、切向量、法向量或旋转体时，用 \`\`\`${SCENE3D_FENCE} 多维 JSON 场景，不再把空间压成平面示意图；需要二维投影或截面时，再另配一张 \`\`\`lo-diagram 或第二个场景。交互场景在聊天和笔记里可直接拖动旋转，不必写“请想象旋转”。
规划要求：首张图回答“空间区域长什么样”，复杂题可配 2 张（三维区域 + 二维投影/截面）；每张图放在对应讲解段落附近（图文邻近），不要堆到文末；图前说明看什么，图后用文字推导。
保持清爽和好看：title ≤ 16 字；核心标注 ≤ 4 个、每个 ≤ 12 字，只标主体、关键平面/曲面和交线，长解释放正文或 caption（1–2 句，说明看什么、得出什么）；3D 场景默认 clean 密度，只在真需要读数时写 detailed。
配色克制：同一张图最多 2–3 种主色，按角色分配而不是轮流上色——主曲面用 blue 或 green，辅助平面用 gray 且低透明度，交线/重点曲线用 orange 或 red，法向/方向用 purple，坐标与辅助线统一 gray；避免红蓝橙紫同时抢眼。主体用较饱和色和 2–2.6 线宽，辅助元素淡化。
结构清楚：先放主体（曲面/立体），再放平面、交线、投影与少量标注；曲面默认 mode:"solid"（用柔和明暗表现体积），需要看到网格时再用 "both" 且 resolution 12–16，不要用密集 wireframe；平面不要画对角线；抛物面/旋转体等圆形边界的区域，把曲面和截平面都设成 shape:"disk"（取 x/y 范围的内切圆），不要用整块方形曲面和方形平面（方角会冒到截平面上方、平面也会多出一圈）；默认相机用 yaw -38、pitch 24 左右，并给 2–3 个 views（默认、俯视、正面/侧视）；steps 按“主体 → 交线/平面 → 截面/投影”展开。
只输出一个 \`\`\`${SCENE3D_FENCE} 代码块，内容是 version 1 的 JSON；不要输出 HTML、SVG、脚本、外链或 JS。坐标与表达式支持参数 id、+ - * / ^、pi、sin/cos/tan、sind/cosd/tand 等；文字用 {表达式} 插值。含参数的几何关系放进 params 做滑块，过程用 steps（可带 camera 视角切换）分步展示。
示例：
\`\`\`${SCENE3D_FENCE}
${SCENE3D_FORMAT_EXAMPLE}
\`\`\`
字段：version(1)、title?、caption?、predict?、density?("clean"|"detailed")、axes?(默认 true)、camera?{yaw,pitch,zoom}（角度制）、views?[{label?,yaw,pitch,zoom?}]、params[{id,label,min,max,step?,value,unit?,interactive?}]、elements、steps[{label,detail?,show?,hide?,params?,camera?,duration?,autoplay?}]。
element 公共字段：kind、id?、label?、color?(accent/blue/green/red/orange/purple/gray)。kind：point{at:[x,y,z],size?}；line/arrow{from,to,dashed?,width?,arrow?}；vector{from,to,showComponents?,dashed?,width?}；curve{points? 或 expr:{x,y,z} 以 t 为参数, from?,to?,arrow?(曲线积分方向)}；surface{expr:"f(x,y)",xFrom?,xTo?,yFrom?,yTo?,resolution?(4–32),opacity?,mode?("solid"|"wireframe"|"both"),shape?("rect"|"disk"),orientation?("up"|"down" 画曲面积分法向箭头)}；plane{z,xFrom?,xTo?,yFrom?,yTo?,opacity?,mode?,shape?("rect"|"disk")}；sphere{center,r,segments?,mode?}；cylinder{cx,cy,z0,z1,r,segments?,mode?}；cone{cx,cy,baseZ,apexZ,r,segments?,mode?}；box{corner,width,depth,height,mode?}；face{points:[...],opacity?}；label{at,text}。曲面积分用 orientation 标出取上侧/下侧法向，曲线积分用 curve.arrow 标方向；图元与坐标要准确、保持在数据范围内；图元一般不超过 24 个。`;

const exampleCheck = parseScene3DSpec(SCENE3D_FORMAT_EXAMPLE);
if (!exampleCheck.ok) {
  throw new Error(`SCENE3D_FORMAT_EXAMPLE invalid: ${exampleCheck.error}`);
}