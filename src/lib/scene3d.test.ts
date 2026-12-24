import { describe, expect, it } from 'vitest';
import {
  DIAGRAM_FORMAT_EXAMPLE,
  SCENE3D_FORMAT_EXAMPLE,
  SCENE3D_MAX_CHARS,
  SCENE3D_PROMPT_GUIDE,
  decideVisualPolicy,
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