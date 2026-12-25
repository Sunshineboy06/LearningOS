import { describe, expect, it } from 'vitest';
import {
  decideVisualPolicy,
  diagramHistoryFromAssistant,
  layoutDiagramGraph,
  parseDiagramSpec,
  renderDiagramStaticFigure,
  renderDiagramSvgString,
  safeFigureFilename,
  sampleDiagramVectorField,
  shouldOfferDiagramInteraction
} from './index';

const parseOk = (raw: string) => {
  const parsed = parseDiagramSpec(raw);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.spec;
};

describe('2D vector fields', () => {
  const fieldSpec = {
    version: 1,
    type: 'plot',
    title: '旋转向量场',
    caption: '箭头表示方向与强弱。',
    density: 'clean',
    view: { xMin: -2, xMax: 2, yMin: -2, yMax: 2, xLabel: 'x', yLabel: 'y', equalAspect: true },
    elements: [
      { kind: 'vectorField', exprX: '-y', exprY: 'x', cols: 6, rows: 6, normalize: true, color: 'blue', label: 'F=(-y,x)' }
    ],
    params: [],
    steps: []
  };

  it('samples a validated field grid and renders arrows locally', () => {
    const spec = parseOk(JSON.stringify(fieldSpec));
    const field = spec.elements[0];
    expect(field.kind).toBe('vectorField');
    let calls = 0;
    const samples = sampleDiagramVectorField(
      field.kind === 'vectorField' ? field : (() => { throw new Error('wrong kind'); })(),
      (expr, extra) => {
        calls++;
        if (expr === '-y') return -(extra?.y ?? 0);
        if (expr === 'x') return extra?.x ?? 0;
        return NaN;
      },
      spec.view
    );
    expect(calls).toBe(72);
    expect(samples).toHaveLength(36);
    expect(samples.every((sample) => Math.abs(sample.magnitude - Math.hypot(sample.x, sample.y)) < 1e-9)).toBe(true);
    expect(samples.every((sample) => Math.abs(sample.x) < 2 && Math.abs(sample.y) < 2)).toBe(true);

    const svg = renderDiagramSvgString(spec, { width: 420, height: 300 });
    expect(svg).toContain('F=(-y,x)');
    expect((svg.match(/<line/g) ?? []).length).toBeGreaterThan(25);
    expect((svg.match(/<polygon/g) ?? []).length).toBeGreaterThan(20);
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('href');

    const figure = renderDiagramStaticFigure(spec);
    expect(figure).toContain('lo-figure-diagram');
    expect(figure).toContain('<svg');
  });

  it('rejects malformed fields and unsafe expressions', () => {
    expect(parseDiagramSpec(JSON.stringify({ ...fieldSpec, elements: [{ kind: 'vectorField', exprX: 'window.alert(1)', exprY: 'x' }] })).ok).toBe(false);
    expect(parseDiagramSpec(JSON.stringify({ ...fieldSpec, elements: [{ kind: 'vectorField', exprX: 'x', exprY: 'y', cols: 2 }] })).ok).toBe(false);
    expect(parseDiagramSpec(JSON.stringify({ ...fieldSpec, elements: [{ kind: 'vectorField', exprX: 'x', exprY: 'y', href: 'https://x' }] })).ok).toBe(false);
    expect(parseDiagramSpec(JSON.stringify({ ...fieldSpec, elements: [{ kind: 'vectorField', exprX: 'x', exprY: 'y', scale: 9 }] })).ok).toBe(false);
  });
});

describe('knowledge dependency graphs', () => {
  const graphSpec = {
    version: 1,
    type: 'graph',
    title: '极限与导数依赖',
    caption: '箭头从先修指向后续。',
    density: 'clean',
    view: { xMin: 0, xMax: 100, yMin: 0, yMax: 100, equalAspect: false, grid: false },
    elements: [
      { kind: 'node', id: 'limit', label: '极限', state: 'mastered', level: 0 },
      { kind: 'node', id: 'continuous', label: '连续', state: 'weak', level: 0 },
      { kind: 'node', id: 'derivative', label: '导数', state: 'learning', level: 1 },
      { kind: 'node', id: 'integral', label: '积分' },
      { kind: 'edge', from: 'limit', to: 'continuous', directed: true },
      { kind: 'edge', from: 'continuous', to: 'derivative', directed: true, label: '前置' },
      { kind: 'edge', from: 'derivative', to: 'integral', directed: true }
    ],
    params: [],
    steps: []
  };

  it('lays out explicit and automatic dependency levels without looping on cycles', () => {
    const spec = parseOk(JSON.stringify(graphSpec));
    const nodes = spec.elements.filter((el) => el.kind === 'node');
    const edges = spec.elements.filter((el) => el.kind === 'edge');
    const positions = layoutDiagramGraph(nodes, edges);
    const limit = positions.get('limit')!;
    const continuous = positions.get('continuous')!;
    const derivative = positions.get('derivative')!;
    const integral = positions.get('integral')!;
    expect(limit.y).toBeCloseTo(continuous.y, 6);
    expect(limit.y).toBeGreaterThan(derivative.y);
    expect(derivative.y).toBeGreaterThan(integral.y);

    const cycle = layoutDiagramGraph(
      [{ id: 'a' }, { id: 'b' }],
      [{ from: 'a', to: 'b' }, { from: 'b', to: 'a' }]
    );
    expect(cycle.get('a')).toBeTruthy();
    expect(cycle.get('b')).toBeTruthy();
  });

  it('renders state colors and directed edges in the static figure', () => {
    const spec = parseOk(JSON.stringify(graphSpec));
    const svg = renderDiagramSvgString(spec, { width: 480, height: 340 });
    expect(svg).toContain('#edf7f1');
    expect(svg).toContain('#fbecea');
    expect(svg).toContain('#fff8e6');
    expect(svg).toContain('前置');
    expect((svg.match(/<polygon/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(svg).not.toContain('<script');
    expect(renderDiagramStaticFigure(spec)).toContain('极限与导数依赖');
    expect(parseDiagramSpec(JSON.stringify({ ...graphSpec, elements: [{ kind: 'node', id: 'a', label: 'A', state: 'done' }] })).ok).toBe(false);
    expect(parseDiagramSpec(JSON.stringify({ ...graphSpec, elements: [{ kind: 'node', id: 'a', label: 'A', level: 1.5 }] })).ok).toBe(false);
  });
});

describe('diagram follow-ups and export helpers', () => {
  it('extracts previous diagram kind and follow-up cues from chat history', () => {
    const scene3d = diagramHistoryFromAssistant('```lo-scene3d\n{"version":1}\n```', '把半径调大一点，再看这张图');
    expect(scene3d).toEqual({ previousHadDiagram: true, previousDiagramKind: '3d', diagramFollowUp: true });
    const plain = diagramHistoryFromAssistant('```lo-diagram\n{"version":1}\n```', '为什么等于 0？');
    expect(plain).toEqual({ previousHadDiagram: true, previousDiagramKind: '2d', diagramFollowUp: false });
    const both = diagramHistoryFromAssistant('```lo-diagram\n{}\n```\n```lo-scene3d\n{}\n```', '旋转一下视角');
    expect(both.previousDiagramKind).toBe('both');
    expect(both.diagramFollowUp).toBe(true);
    expect(diagramHistoryFromAssistant('只有文字', '这个图呢')).toEqual({ previousHadDiagram: false, diagramFollowUp: false });
  });

  it('keeps follow-up questions in the same 3D medium and ties them to the previous figure', () => {
    const followUp = decideVisualPolicy({
      latest: '把半径调大一点，再看这张图',
      previousHadDiagram: true,
      previousDiagramKind: '3d',
      diagramFollowUp: true
    });
    expect(followUp).toMatchObject({ level: 'prefer', is3D: true, reason: 'diagram_followup' });
    expect(followUp.directive).toContain('沿用上一张图');
    expect(followUp.directive).toContain('lo-scene3d');

    const plain = decideVisualPolicy({
      latest: '把半径调大一点，再看这张图',
      previousHadDiagram: true,
      previousDiagramKind: '2d',
      diagramFollowUp: true
    });
    expect(plain.is3D).toBeUndefined();
    expect(plain.directive).toContain('lo-diagram');

    expect(decideVisualPolicy({
      latest: '把这个图保存到资料库',
      previousHadDiagram: true,
      previousDiagramKind: '2d',
      diagramFollowUp: true
    }).level).toBe('none');
    expect(decideVisualPolicy({
      latest: '不要再画图，直接讲',
      previousHadDiagram: true,
      diagramFollowUp: true
    }).level).toBe('none');
  });

  it('builds safe local SVG filenames', () => {
    const clean = safeFigureFilename('抛物面 / 交线: 图?');
    expect(clean.endsWith('.svg')).toBe(true);
    expect(clean).not.toMatch(/[<>:"/\\|?*]/);
    expect(safeFigureFilename(undefined, '图示')).toBe('图示.svg');
    expect(safeFigureFilename('已有.svg')).toBe('已有.svg');
  });

  it('routes explicit Chinese drawing requests to 2D diagrams instead of ASCII art', () => {
    const region = decideVisualPolicy({ latest: '用一张图画出 $y=x^2$ 与 $y=2-x$ 围成的区域，并标出交点。' });
    expect(region).toMatchObject({ level: 'require', kind: 'region', reason: 'explicit_request' });
    expect(region.is3D).toBeUndefined();
    expect(region.directive).toContain('lo-diagram');
    expect(shouldOfferDiagramInteraction('用一张图画出 $y=x^2$ 与 $y=2-x$ 围成的区域', 'ASCII 字符画')).toBe(true);

    const field = decideVisualPolicy({ latest: '画一个二维向量场 $F(x,y)=(-y,x)$，并用箭头标出 $(1,0)$ 和 $(0,1)$ 两点的方向。' });
    expect(field).toMatchObject({ level: 'require', kind: 'vector', reason: 'explicit_request' });
    expect(field.is3D).toBeUndefined();
    expect(field.directive).toContain('lo-diagram');

    const projectile = decideVisualPolicy({ latest: '生成一个斜抛运动轨迹图，可以切换抛射角度研究物理关系' });
    expect(projectile).toMatchObject({ level: 'require', category: 'physics', reason: 'explicit_request' });
    expect(projectile.directive).toContain('lo-visual');
  });
});