import { describe, expect, it } from 'vitest';
import {
  DIAGRAM_FORMAT_EXAMPLE,
  SCENE3D_FORMAT_EXAMPLE,
  SCENE3D_MAX_CHARS,
  SCENE3D_PROMPT_GUIDE,
  decideVisualPolicy,
  diagramHistoryFromAssistant,
  parseDiagramSpec,
  parseScene3DSpec,
  projectScene3D,
  renderDiagramStaticFigure,
  renderDiagramSvgString,
  renderScene3DStaticFigure,
  renderScene3DSvgString,
  renderStaticFigurePanels,
  scene3DCameraForStep,
  scene3DParamsForStep,
  scene3DVisibleIdsForStep,
  shouldOfferDiagramInteraction
} from './index';

const parseOk = (raw: string) => {
  const parsed = parseScene3DSpec(raw);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.spec;
};

describe('lo-scene3d parser', () => {
  it('accepts the published example and rejects unsafe or malformed specs', () => {
    expect(parseScene3DSpec(SCENE3D_FORMAT_EXAMPLE).ok).toBe(true);
    expect(SCENE3D_PROMPT_GUIDE).toContain('lo-scene3d');
    expect(parseScene3DSpec('').ok).toBe(false);
    expect(parseScene3DSpec('{bad json').ok).toBe(false);
    expect(parseScene3DSpec(JSON.stringify({ version: 2, elements: [] })).ok).toBe(false);
    expect(parseScene3DSpec(JSON.stringify({ version: 1, elements: [], script: 'alert(1)' })).ok).toBe(false);
    expect(parseScene3DSpec(JSON.stringify({
      version: 1,
      elements: [{ kind: 'point', at: [0, 0, 0], onclick: 'alert(1)' }]
    })).ok).toBe(false);
    expect(parseScene3DSpec(JSON.stringify({
      version: 1,
      elements: [{ kind: 'surface', expr: 'window.alert(1)' }]
    })).ok).toBe(false);
    expect(parseScene3DSpec('x'.repeat(SCENE3D_MAX_CHARS + 20)).ok).toBe(false);
    expect(parseScene3DSpec(JSON.stringify({
      version: 1,
      elements: Array.from({ length: 61 }, () => ({ kind: 'point', at: [0, 0, 0] }))
    })).ok).toBe(false);
  });

  it('tolerates model-emitted aliases, numeric expressions, style extras and extra views', () => {
    const spec = parseOk(JSON.stringify({
      version: '1',
      views: [
        { label: '默认', yaw: '-40', pitch: '25' },
        { yaw: 0, pitch: 0 },
        { label: '默认', yaw: 10, pitch: 10 },
        { yaw: 20, pitch: 20 },
        { label: '多余视角', yaw: 30, pitch: 30 }
      ],
      elements: [
        { kind: 'sphere', center: { x: 0, y: 0, z: 0 }, radius: 2, segments: '32', stroke: 'blue', fontSize: 12 },
        { kind: 'curve', expr: { x: 0, y: '0', z: 't' }, from: -1, to: 1, color: 'gray' },
        { kind: 'vectorField', exprX: '-y', exprY: 'x', exprZ: 0, nx: '5', ny: '5', nz: '1' },
        { kind: 'surface', expr: 'z = x**2 + y**2', shape: 'disk', strokeWidth: 2, color: '#3d7fb4' },
        { kind: 'plane', z: 'z=2', xFrom: -2, xTo: 2, yFrom: -2, yTo: 2, shape: 'disk', color: 'royalblue' }
      ],
      steps: [{ detail: '无标题步骤' }]
    }));
    expect(spec.views?.length).toBe(4);
    expect(spec.elements[0]).toMatchObject({ kind: 'sphere', r: 2, segments: 24, color: 'blue' });
    expect(spec.elements[1]).toMatchObject({ kind: 'curve', expr: { x: '0', y: '0', z: 't' } });
    expect(spec.elements[2]).toMatchObject({ kind: 'vectorField', expr: { x: '-y', y: 'x', z: '0' } });
    expect(spec.elements[3]).toMatchObject({ kind: 'surface', expr: 'x**2 + y**2', color: 'blue' });
    expect(spec.elements[4]).toMatchObject({ kind: 'plane', z: '2' });
    expect(spec.steps[0].label).toBe('步骤 1');
    expect(projectScene3D(spec, { width: 400, height: 300 }).lines.length).toBeGreaterThan(0);
  });

  it('normalizes common 3D field aliases, lifts 2D coordinates and salvages one broken primitive', () => {
    const spec = parseOk(JSON.stringify({
      title: '三维受力示意',
      items: [
        { kind: 'ball', position: [1, 2, 3], radius: 1, color: 'royalblue', smooth: true },
        { kind: 'segment', start: [0, 0], end: [1, 1, 1], strokeWidth: 2 },
        { kind: 'vector', from: { x: 0, y: 0 }, to: { x: 1, y: 0, z: 0 }, fillColor: 'red' },
        { kind: 'helix', expr: '(cos(t), sin(t), t/3)', domain: [0, 6.283], arrow: true },
        { kind: 'field', expr: '(-y, x, 0)', xRange: [-2, 2], yRange: [-2, 2], nx: 4, ny: 4, nz: 1 },
        { kind: 'mesh', z: 'x^2+y^2', xMin: -2, xMax: 2, yMin: -2, yMax: 2, shape: 'circle', mode: 'filled' },
        { kind: 'triangle', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] },
        { kind: 'text', position: [0, 0, 2], content: 'P' },
        { kind: 'box', center: [0, 0, 0], size: [2, 3, 4] },
        { kind: 'cone', center: [0, 0, 0], radius: 1, zMin: 0, zMax: 2, segments: 99 },
        { kind: 'plane', height: 1, shape: 'square', xMin: -1, xMax: 1, yMin: -1, yMax: 1 },
        { kind: 'point', at: 'bad' }
      ],
      camera: { azimuth: 30, elevation: 20, scale: 1.2 },
      views: { label: '俯视', yaw: 0, pitch: 85 },
      params: [{ name: 'a', range: [0, 2], default: 1 }],
      steps: [{ title: '第一步', visible: 'none', params: { missing: 1 } }]
    }));
    expect(spec.elements.map((el) => el.kind)).toEqual([
      'sphere', 'line', 'vector', 'curve', 'vectorField', 'surface', 'face', 'label', 'box', 'cone', 'plane'
    ]);
    expect(spec.elements[0]).toMatchObject({ kind: 'sphere', center: [1, 2, 3], r: 1 });
    expect(spec.elements[2]).toMatchObject({ kind: 'vector', from: [0, 0, 0], to: [1, 0, 0] });
    expect(spec.elements[5]).toMatchObject({ kind: 'surface', expr: 'x^2+y^2', shape: 'disk', mode: 'solid' });
    expect(spec.camera).toMatchObject({ yaw: 30, pitch: 20, zoom: 1.2 });
    expect(spec.views?.[0]).toMatchObject({ label: '俯视', yaw: 0, pitch: 85 });
    expect(spec.steps[0]).toMatchObject({ label: '第一步' });
    const svg = renderScene3DSvgString(spec, { width: 480, height: 340 });
    expect(svg).toContain('<svg');
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('undefined');
  });

  it('renders every 3D primitive across cameras and keeps all coordinates finite', () => {
    const spec = parseOk(JSON.stringify({
      version: 1,
      title: '3D 全图元矩阵',
      caption: '覆盖全部三维图元。',
      density: 'detailed',
      camera: { yaw: -40, pitch: 25, zoom: 1 },
      params: [{ id: 'a', label: 'a', min: 0, max: 2, step: 0.1, value: 1 }],
      views: [
        { label: '斜视', yaw: -40, pitch: 25 },
        { label: '俯视', yaw: 0, pitch: 85 },
        { label: '正面', yaw: 0, pitch: 0 },
        { label: '侧视', yaw: 90, pitch: 0 }
      ],
      elements: [
        { kind: 'point', id: 'pt', at: [1, 0, 0], label: 'P', size: 5 },
        { kind: 'line', id: 'axisLine', from: [-2, 0, 0], to: [2, 0, 0], dashed: true },
        { kind: 'arrow', id: 'arrowY', from: [0, 0, 0], to: [0, 2, 0], label: '+y' },
        { kind: 'line', id: 'both', from: [0, -2, 0], to: [0, 2, 0], arrow: 'both' },
        { kind: 'vector', id: 'vec', from: [0, 0, 0], to: [1, 1, 1], showComponents: true, color: 'purple', label: 'v' },
        { kind: 'curve', id: 'helix', expr: { x: 'cos(t)', y: 'sin(t)', z: 't/3' }, from: 0, to: '2*pi', arrow: true, color: 'orange', label: '螺旋' },
        { kind: 'curve', id: 'poly', points: [[0, 0, 0], [1, 0, 1], [1, 1, 2]], color: 'red' },
        { kind: 'vectorField', id: 'vf', expr: { x: '-y', y: 'x', z: '0' }, xFrom: -2, xTo: 2, yFrom: -2, yTo: 2, zFrom: -1, zTo: 1, nx: 4, ny: 4, nz: 2, scale: 0.5, color: 'blue' },
        { kind: 'surface', id: 'paraboloid', expr: 'a*(x^2+y^2)/4 - 1', xFrom: -2, xTo: 2, yFrom: -2, yTo: 2, resolution: 8, shape: 'disk', mode: 'both', color: 'green', label: '曲面1' },
        { kind: 'surface', id: 'saddle', expr: 'x^2 - y^2', xFrom: -1.5, xTo: 1.5, yFrom: -1.5, yTo: 1.5, resolution: 8, mode: 'wireframe', color: 'red' },
        { kind: 'plane', id: 'plane', z: 1, xFrom: -2, xTo: 2, yFrom: -2, yTo: 2, shape: 'disk', mode: 'both', color: 'gray', label: 'z=1' },
        { kind: 'sphere', id: 'ball', center: [0, 0, 0], r: 1.5, segments: 12, mode: 'both', color: 'blue', label: '球' },
        { kind: 'cylinder', id: 'cyl', cx: 2, cy: 1, z0: 0, z1: 1.5, r: 0.4, segments: 10, mode: 'both', color: 'purple', label: '柱' },
        { kind: 'cone', id: 'cone', cx: -2, cy: 1, baseZ: 0, apexZ: 1.5, r: 0.5, segments: 10, color: 'orange', label: '锥' },
        { kind: 'box', id: 'box', corner: [-1, -1, 0], width: 0.5, depth: 0.5, height: 0.5, mode: 'both', color: 'blue', label: '盒' },
        { kind: 'face', id: 'face', points: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], color: 'green', opacity: 0.3, label: '面' },
        { kind: 'label', id: 'topLabel', at: [0, 0, 2.2], text: 'z轴' }
      ],
      steps: [{ label: '全显' }, { label: '只看曲线', hide: ['vf', 'ball'] }]
    }));
    expect(spec.elements).toHaveLength(17);
    expect(spec.views?.length).toBe(4);
    for (const yaw of [-90, 0, 90, 180]) {
      for (const pitch of [-80, -30, 0, 30, 80]) {
        const projection = projectScene3D(spec, { width: 520, height: 380, camera: { yaw, pitch, zoom: 1 }, visibleIds: scene3DVisibleIdsForStep(spec, 1) });
        expect(projection.polygons.length).toBeGreaterThan(0);
        expect(projection.lines.length).toBeGreaterThan(0);
        expect(projection.labels.length).toBeGreaterThan(0);
        for (const poly of projection.polygons) {
          expect(poly.points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
        }
        for (const line of projection.lines) {
          expect(line.points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
        }
      }
    }
    const svg = renderScene3DSvgString(spec, { width: 520, height: 380, params: scene3DParamsForStep(spec, 0), visibleIds: scene3DVisibleIdsForStep(spec, 0), showAllLabels: true });
    expect(svg).toContain('<svg');
    expect(svg).toContain('3D 全图元矩阵');
    expect(svg).not.toContain('NaN');
    for (const text of ['P', '球', '柱', '锥', '盒', '面', 'z轴']) expect(svg).toContain(text);
  });

  it('points arrows, normals and 3D vector fields in the right screen direction for each camera', () => {
    const arrowOf = (elements: unknown[], camera: { yaw: number; pitch: number }) => {
      const spec = parseOk(JSON.stringify({ version: 1, axes: false, camera: { ...camera, zoom: 1 }, elements }));
      const projection = projectScene3D(spec, { width: 400, height: 300 });
      const arrow = projection.lines.find((line) => line.arrow === true);
      expect(arrow).toBeTruthy();
      const points = arrow!.points;
      return { from: points[0], to: points[points.length - 1] };
    };
    const vector = (to: number[]) => [{ kind: 'vector', from: [0, 0, 0], to, width: 2 }];
    const right = arrowOf(vector([1, 0, 0]), { yaw: 0, pitch: 0 });
    expect(right.to[0]).toBeGreaterThan(right.from[0]);
    const left = arrowOf(vector([1, 0, 0]), { yaw: 180, pitch: 0 });
    expect(left.to[0]).toBeLessThan(left.from[0]);
    const up = arrowOf(vector([0, 0, 1]), { yaw: 0, pitch: 0 });
    expect(up.to[1]).toBeLessThan(up.from[1]);
    const down = arrowOf(vector([0, 0, -1]), { yaw: 0, pitch: 0 });
    expect(down.to[1]).toBeGreaterThan(down.from[1]);
    const depth = arrowOf(vector([0, 1, 0]), { yaw: 0, pitch: 0 });
    expect(Math.abs(depth.to[0] - depth.from[0])).toBeLessThan(0.01);

    // Vector field directions: +x with yaw 0 / 180, and +z / -z vertical.
    const field = (expr: { x: string; y: string; z: string }, camera: { yaw: number; pitch: number }) => arrowOf([
      { kind: 'vectorField', expr, xFrom: -1, xTo: 1, yFrom: -1, yTo: 1, zFrom: 0, zTo: 0, nx: 1, ny: 1, nz: 1, scale: 1, width: 2 }
    ], camera);
    expect(field({ x: '1', y: '0', z: '0' }, { yaw: 0, pitch: 0 }).to[0]).toBeGreaterThan(field({ x: '1', y: '0', z: '0' }, { yaw: 0, pitch: 0 }).from[0]);
    expect(field({ x: '1', y: '0', z: '0' }, { yaw: 180, pitch: 0 }).to[0]).toBeLessThan(field({ x: '1', y: '0', z: '0' }, { yaw: 180, pitch: 0 }).from[0]);
    expect(field({ x: '0', y: '0', z: '1' }, { yaw: 0, pitch: 0 }).to[1]).toBeLessThan(field({ x: '0', y: '0', z: '1' }, { yaw: 0, pitch: 0 }).from[1]);
    expect(field({ x: '0', y: '0', z: '-1' }, { yaw: 0, pitch: 0 }).to[1]).toBeGreaterThan(field({ x: '0', y: '0', z: '-1' }, { yaw: 0, pitch: 0 }).from[1]);

    // Curve arrow follows t increasing.
    const curveArrow = (x: string) => arrowOf([{ kind: 'curve', expr: { x, y: '0', z: '0' }, from: 0, to: 1, arrow: true }], { yaw: 0, pitch: 0 });
    expect(curveArrow('t').to[0]).toBeGreaterThan(curveArrow('t').from[0]);
    expect(curveArrow('-t').to[0]).toBeLessThan(curveArrow('-t').from[0]);

    // Surface orientation normals point up for 'up' and down for 'down'.
    const normalArrow = (orientation: 'up' | 'down') => arrowOf([
      { kind: 'surface', expr: 'x^2 + y^2', xFrom: -1, xTo: 1, yFrom: -1, yTo: 1, resolution: 6, mode: 'wireframe', orientation }
    ], { yaw: 0, pitch: 0 });
    expect(normalArrow('up').to[1]).toBeLessThan(normalArrow('up').from[1]);
    expect(normalArrow('down').to[1]).toBeGreaterThan(normalArrow('down').from[1]);
  });

  it('renders a 3D vector field on a grid, including model-emitted arrowHead and axis curve', () => {
    const spec = parseOk(JSON.stringify({
      version: 1,
      title: '旋转向量场 F = (-y, x, 0)',
      params: [{ id: 'k', label: '强度系数 k', min: 0.2, max: 1.5, step: 0.1, value: 0.6 }],
      elements: [
        { kind: 'vectorField', id: 'vf', expr: { x: '-k*y', y: 'k*x', z: '0' }, xFrom: -2, xTo: 2, yFrom: -2, yTo: 2, zFrom: -1, zTo: 1, nx: 5, ny: 5, nz: 3, color: 'blue', scale: 0.5, arrowHead: 0.18, label: 'F=(-y, x, 0)' },
        { kind: 'curve', id: 'axis', expr: { x: '0', y: '0', z: 't' }, from: -1.5, to: 1.5, color: 'gray' }
      ]
    }));
    const projection = projectScene3D(spec, { width: 520, height: 380 });
    expect(projection.lines.filter((line) => line.arrow).length).toBeGreaterThanOrEqual(40);
    expect(projection.lines.every((line) => line.points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)))).toBe(true);
    const svg = renderScene3DSvgString(spec, { width: 400, height: 300 });
    expect(svg).toContain('<svg');
    expect(svg).not.toContain('NaN');
  });

  it('clamps model-emitted style numbers instead of rejecting the whole scene', () => {
    const spec = parseOk(JSON.stringify({
      version: 1,
      title: '球被平面截出的球冠',
      camera: { yaw: 20, pitch: 95, zoom: 6 },
      elements: [
        { kind: 'sphere', id: 'ball', center: [0, 0, 0], r: 2, segments: 48, opacity: 1.4, mode: 'both' },
        { kind: 'surface', id: 'cap', expr: 'x^2 + y^2', resolution: 64, opacity: -0.2 },
        { kind: 'line', id: 'l', from: [0, 0, 0], to: [1, 0, 0], width: 20 },
        { kind: 'point', id: 'p', at: [0, 0, 1], size: 30 }
      ],
      steps: [{ label: '看球冠', show: ['ball', 'missing'], duration: 99999 }]
    }));
    expect(spec.camera).toEqual({ yaw: 20, pitch: 85, zoom: 4 });
    expect(spec.elements[0]).toMatchObject({ kind: 'sphere', segments: 24, opacity: 1 });
    expect(spec.elements[1]).toMatchObject({ kind: 'surface', resolution: 32, opacity: 0 });
    expect(spec.elements[2]).toMatchObject({ kind: 'line', width: 6 });
    expect(spec.elements[3]).toMatchObject({ kind: 'point', size: 12 });
    expect(spec.steps[0]).toMatchObject({ show: ['ball'], duration: 12000 });
    expect(projectScene3D(spec, { width: 400, height: 300 }).polygons.length).toBeGreaterThan(0);
  });

  it('tolerates model-emitted param bounds written as numeric strings or expressions', () => {
    const spec = parseOk(JSON.stringify({
      version: 1,
      title: '半球水平切片',
      params: [
        { id: 'R', label: '半径', min: '0', max: '2', value: '1.5' },
        { id: 'z0', label: '切片高度', min: '0', max: 'sqrt(4)', value: '0.5' },
        { id: 'phi', label: '角度', min: 0, value: 1 }
      ],
      elements: [
        { kind: 'sphere', center: [0, 0, 0], r: 'R', mode: 'wireframe' },
        { kind: 'plane', z: 'z0', shape: 'disk' }
      ]
    }));
    expect(spec.params[0]).toMatchObject({ id: 'R', min: 0, max: 2, value: 1.5 });
    expect(spec.params[1]).toMatchObject({ id: 'z0', min: 0, max: 2, value: 0.5 });
    expect(spec.params[2].min).toBe(0);
    expect(spec.params[2].max).toBeGreaterThan(1);
  });

  it('tracks parameters, visibility and camera across steps and interpolates labels', () => {
    const spec = parseOk(JSON.stringify({
      version: 1,
      title: '步骤测试',
      caption: '半径 r={r}',
      predict: '先想想 r={r} 时交线如何变化',
      params: [{ id: 'r', label: '半径', min: 1, max: 4, value: 2 }],
      elements: [
        { kind: 'point', id: 'p1', at: [0, 0, 0], label: '原点' },
        { kind: 'point', id: 'p2', at: ['r', 0, 0], label: 'P({r})' },
        { kind: 'sphere', id: 's', center: [0, 0, 0], r: 'r', mode: 'wireframe' }
      ],
      steps: [
        { label: '第一步', params: { r: 3 } },
        { label: '第二步', hide: ['p1'], camera: { yaw: 0, pitch: 60, zoom: 1.4 } }
      ]
    }));
    expect(spec.caption).toBe('半径 r={r}');
    expect(spec.predict).toContain('{r}');
    expect(scene3DParamsForStep(spec, 0).r).toBe(3);
    expect(scene3DParamsForStep(spec, 1).r).toBe(3);
    expect(scene3DParamsForStep(spec, 2).r).toBe(3);
    expect(scene3DVisibleIdsForStep(spec, 0)?.has('p1')).toBe(true);
    expect(scene3DVisibleIdsForStep(spec, 2)?.has('p1')).toBe(false);
    expect(scene3DVisibleIdsForStep(spec, 2)?.has('p2')).toBe(true);
    expect(scene3DCameraForStep(spec, 2)).toEqual({ yaw: 0, pitch: 60, zoom: 1.4 });
  });
});

describe('lo-scene3d projection and static output', () => {
  it('projects surfaces, plane and intersection curve with depth sorting and clean labels', () => {
    const spec = parseOk(SCENE3D_FORMAT_EXAMPLE);
    const projection = projectScene3D(spec, { width: 520, height: 380 });
    expect(projection.polygons.length).toBeGreaterThan(100);
    expect(projection.lines.length).toBeGreaterThan(1);
    expect(projection.labels.length).toBeGreaterThan(0);
    for (let i = 1; i < projection.polygons.length; i++) {
      expect(projection.polygons[i - 1].depth).toBeGreaterThanOrEqual(projection.polygons[i].depth);
    }
    const rotated = projectScene3D(spec, { width: 520, height: 380, camera: { yaw: 40, pitch: 35, zoom: 1.5 } });
    expect(rotated.camera).toEqual({ yaw: 40, pitch: 35, zoom: 1.5 });
    const before = projection.polygons[0].points[0];
    const after = rotated.polygons[0].points[0];
    expect(Math.hypot(after[0] - before[0], after[1] - before[1])).toBeGreaterThan(1);
  });

  it('budgets clean labels and reveals all core labels on demand', () => {
    const spec = parseOk(JSON.stringify({
      version: 1,
      elements: Array.from({ length: 10 }, (_, i) => ({ kind: 'point', at: [i - 5, 1, 0], label: `点 ${i}` }))
    }));
    const clean = projectScene3D(spec, { width: 520, height: 380 });
    expect(clean.totalCoreLabels).toBeGreaterThan(6);
    expect(clean.labels.length).toBeLessThan(clean.totalCoreLabels);
    expect(clean.hiddenLabelCount).toBeGreaterThan(0);
    const all = projectScene3D(spec, { width: 520, height: 380, showAllLabels: true });
    expect(all.labels.length).toBeGreaterThan(clean.labels.length);
    expect(all.hiddenLabelCount).toBe(0);
    const hidden = projectScene3D(spec, { width: 520, height: 380, showLabels: false });
    expect(hidden.labels).toHaveLength(0);
  });

  it('emits local-only SVG strings and multi-view static figures with escaped text', () => {
    const spec = parseOk(JSON.stringify({
      version: 1,
      title: '<script>alert(1)</script>曲面',
      caption: '图注 <b>不应成为标签</b>',
      elements: [{ kind: 'sphere', center: [0, 0, 0], r: 1, mode: 'wireframe' }]
    }));
    const svg = renderScene3DSvgString(spec, { width: 400, height: 300 });
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('href');
    expect(svg).not.toContain('<b');
    expect(svg).toContain('&lt;script&gt;');

    const figure = renderScene3DStaticFigure(spec);
    expect(figure).toContain('lo-figure-scene3d');
    expect(figure).toContain('is-scene3d');
    expect((figure.match(/<svg/g) ?? []).length).toBe(3);
    expect(figure).toContain('默认视角');
    expect(figure).toContain('俯视投影');
    expect(figure).not.toContain('<script');
    expect(figure).toContain('&lt;script&gt;');

    const panels = renderStaticFigurePanels('scene3d', JSON.stringify(spec));
    expect(panels.ok).toBe(true);
    if (panels.ok) expect(panels.data.panels).toHaveLength(3);
    expect(renderStaticFigurePanels('scene3d', '{bad').ok).toBe(false);
    expect(renderStaticFigurePanels('diagram', '{"version":1,"type":"plot","elements":[]}').ok).toBe(true);
  });
});

describe('3D oriented surfaces and curve direction', () => {
  it('draws surface orientation normals and a curve arrow for surface/line integrals', () => {
    const baseRaw = {
      version: 1,
      elements: [
        { kind: 'surface', expr: 'x^2 + y^2', xFrom: -1, xTo: 1, yFrom: -1, yTo: 1, resolution: 6, mode: 'wireframe' },
        { kind: 'curve', points: [[0, 0, 0], [1, 0, 0], [1, 1, 0]], width: 2 }
      ]
    };
    const orientedSpec = parseOk(JSON.stringify({
      version: 1,
      density: 'detailed',
      elements: [
        { kind: 'surface', expr: 'x^2 + y^2', xFrom: -1, xTo: 1, yFrom: -1, yTo: 1, resolution: 6, mode: 'wireframe', orientation: 'up' },
        { kind: 'curve', points: [[0, 0, 0], [1, 0, 0], [1, 1, 0]], width: 2, arrow: true }
      ]
    }));
    const base = projectScene3D(parseOk(JSON.stringify(baseRaw)), { width: 520, height: 380 });
    const oriented = projectScene3D(orientedSpec, { width: 520, height: 380 });
    // 3x3 normal arrows add purple lines and an extra arrowhead on the curve end.
    expect(oriented.lines.length).toBeGreaterThan(base.lines.length + 7);
    expect(oriented.lines.some((line) => line.color === '#7a5bb0' && line.arrow === true)).toBe(true);
    expect(oriented.lines.filter((line) => line.arrow === true).length).toBeGreaterThan(9);

    const downSpec = parseOk(JSON.stringify({
      version: 1,
      density: 'detailed',
      elements: [{ kind: 'surface', expr: 'x^2 + y^2', xFrom: -1, xTo: 1, yFrom: -1, yTo: 1, resolution: 6, mode: 'wireframe', orientation: 'down' }]
    }));
    const down = projectScene3D(downSpec, { width: 520, height: 380 });
    expect(down.lines.some((line) => line.color === '#7a5bb0')).toBe(true);
    expect(oriented.lines.length - down.lines.length).toBe(2);

    const svg = renderScene3DSvgString(orientedSpec, { width: 480, height: 340 });
    expect(svg).toContain('#7a5bb0');
    expect(svg).toContain('<polygon');
    expect(svg).not.toContain('<script');
    expect(parseScene3DSpec(JSON.stringify({
      version: 1,
      elements: [{ kind: 'surface', expr: 'x^2+y^2', orientation: 'sideways' }]
    })).ok).toBe(false);
    expect(parseScene3DSpec(JSON.stringify({
      version: 1,
      elements: [{ kind: 'plane', z: 1, shape: 'oval' }]
    })).ok).toBe(false);
  });

  it('supports rect/disk planar shapes for rounded regions', () => {
    const diskSpec = parseOk(JSON.stringify({
      version: 1,
      elements: [
        { kind: 'surface', expr: 'x^2+y^2', xFrom: -2, xTo: 2, yFrom: -2, yTo: 2, resolution: 4, shape: 'disk' },
        { kind: 'plane', z: 4, xFrom: -2, xTo: 2, yFrom: -2, yTo: 2, shape: 'disk' }
      ]
    }));
    const projection = projectScene3D(diskSpec, { width: 520, height: 380 });
    expect(projection.polygons.length).toBeGreaterThan(20);
    expect(projection.polygons.every((poly) => poly.points.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)))).toBe(true);
    const svg = renderScene3DSvgString(diskSpec, { width: 400, height: 300 });
    expect(svg).toContain('<polygon');
    expect(svg).not.toContain('NaN');
  });
});

describe('3D visual policy', () => {
  it('routes spatial topics to lo-scene3d while still respecting explicit requests', () => {
    const decision = decideVisualPolicy({ latest: '三重积分的积分区域长什么样？' });
    expect(decision.is3D).toBe(true);
    expect(decision.directive).toContain('lo-scene3d');
    expect(shouldOfferDiagramInteraction('画个三维球面', '只是文字')).toBe(true);
    expect(shouldOfferDiagramInteraction('画个三维球面', '```lo-scene3d\n{}\n```')).toBe(false);
    expect(decideVisualPolicy({ latest: '不要画图，直接写公式' }).level).toBe('none');
  });

  it('recognizes casual 3d/立体 requests and 2d-to-3d follow-up corrections', () => {
    for (const latest of ['随便画一个3d示意图', '随便画个3D图', '来一张立体示意图']) {
      const decision = decideVisualPolicy({ latest });
      expect(decision.is3D).toBe(true);
      expect(decision.directive).toContain('lo-scene3d');
    }
    const history = diagramHistoryFromAssistant('```lo-diagram\n{"version":1}\n```', '立体示意图不是3d的，也不可以拖动切换视角');
    expect(history).toEqual({ previousHadDiagram: true, previousDiagramKind: '2d', diagramFollowUp: true });
    const followUp = decideVisualPolicy({ latest: '立体示意图不是3d的，也不可以拖动切换视角', ...history });
    expect(followUp).toMatchObject({ level: 'prefer', is3D: true });
    expect(followUp.directive).toContain('lo-scene3d');
  });
});

describe('2D static figures', () => {
  it('renders local SVG and multi-step figures from the shared 2D schema', () => {
    const parsed = parseDiagramSpec(DIAGRAM_FORMAT_EXAMPLE);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const svg = renderDiagramSvgString(parsed.spec, { width: 420, height: 300 });
    expect(svg).toContain('<svg');
    expect(svg).toContain('极坐标面积元');
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('href');
    const figure = renderDiagramStaticFigure(parsed.spec);
    expect(figure).toContain('lo-figure-diagram');
    expect((figure.match(/<svg/g) ?? []).length).toBe(2);
    expect(figure).toContain('第 1 步');
    expect(figure).toContain('第 2 步');
    expect(figure).toContain('面积元');
  });
});