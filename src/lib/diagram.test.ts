import { describe, expect, it } from 'vitest';
import {
  cleanDiagramLabel,
  compileDiagramExpression,
  DIAGRAM_FORMAT_EXAMPLE,
  DIAGRAM_KIND_GUIDES,
  DIAGRAM_MAX_CHARS,
  DIAGRAM_PROMPT_GUIDE,
  diagramPromptGuide,
  evaluateDiagramExpression,
  formatDiagramNumber,
  interpolateDiagramText,
  parseDiagramSpec
} from './diagram';
import { parseMarkdown } from './markdown';
import { renderDiagramSvgString } from './diagram-static';

describe('diagram expressions are restricted arithmetic', () => {
  it('evaluates params, constants, degree helpers and precedence', () => {
    expect(evaluateDiagramExpression('r*cosd(20)', { r: 2 })).toBeCloseTo(1.879385, 5);
    expect(evaluateDiagramExpression('-2^2 + 3*pi/2', {})).toBeCloseTo(-4 + 1.5 * Math.PI, 6);
    expect(evaluateDiagramExpression('max(0, r-0.3) + sqrt(9) + pow(2, 3) + clamp(5, 0, 2)', { r: 1.5 })).toBeCloseTo(1.2 + 3 + 8 + 2, 6);
    expect(formatDiagramNumber(1.23456)).toBe('1.235');
    expect(formatDiagramNumber(-0)).toBe('0');
  });

  it('rejects scripts, unknown names, property access and non-numeric text', () => {
    expect(() => compileDiagramExpression('alert(1)', [])).toThrow();
    expect(() => compileDiagramExpression('window.location', [])).toThrow();
    expect(() => compileDiagramExpression('r;alert(1)', ['r'])).toThrow();
    expect(() => compileDiagramExpression('"1"', [])).toThrow();
    expect(() => compileDiagramExpression('`${1}`', [])).toThrow();
    expect(() => compileDiagramExpression('constructor(1)', [])).toThrow();
    expect(() => compileDiagramExpression('sqrt(1,2)', [])).toThrow();
    expect(() => compileDiagramExpression('r+', ['r'])).toThrow();
  });

  it('interpolates labels with formatted numbers', () => {
    expect(interpolateDiagramText('r = {r}，弧长 = {r*0.61}', (expr) => evaluateDiagramExpression(expr, { r: 2 }))).toBe('r = 2，弧长 = 1.22');
  });
});

describe('versioned diagram validation', () => {
  it('parses the shared prompt example (same source as parser tests)', () => {
    const parsed = parseDiagramSpec(DIAGRAM_FORMAT_EXAMPLE);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.spec.title).toBe('极坐标面积元');
    expect(parsed.spec.caption).toContain('蓝色扇环');
    expect(parsed.spec.density).toBe('clean');
    expect(parsed.spec.params[0]).toMatchObject({ id: 'r', min: 1, max: 3 });
    expect(parsed.spec.elements.some((el) => el.kind === 'sector')).toBe(true);
    expect(parsed.spec.steps).toHaveLength(2);
    expect(DIAGRAM_PROMPT_GUIDE).toContain('```lo-diagram');
    expect(DIAGRAM_PROMPT_GUIDE).toContain(DIAGRAM_FORMAT_EXAMPLE);
    expect(DIAGRAM_PROMPT_GUIDE).toContain('caption');
    expect(DIAGRAM_PROMPT_GUIDE).toContain('图文邻近');
    expect(DIAGRAM_PROMPT_GUIDE).toContain('核心标注 ≤ 4 个');
    expect(diagramPromptGuide('region')).toContain(DIAGRAM_KIND_GUIDES.region);
    expect(diagramPromptGuide('flow')).toContain('自动布局');
  });

  it('tolerates model-emitted param bounds written as numeric strings or constant expressions', () => {
    const parsed = parseDiagramSpec(JSON.stringify({
      version: 1,
      type: 'plot',
      params: [
        { id: 'z0', label: '切片高度', min: '0', max: '1', value: '0.5' },
        { id: 'theta', label: '角度', min: 0, max: '2*pi', value: 'pi/2' },
        { id: 'r', label: '半径', min: 0, value: 0.5 }
      ],
      elements: []
    }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.spec.params[0]).toMatchObject({ id: 'z0', min: 0, max: 1, value: 0.5 });
    expect(parsed.spec.params[1].max).toBeCloseTo(2 * Math.PI, 6);
    expect(parsed.spec.params[1].value).toBeCloseTo(Math.PI / 2, 6);
    expect(parsed.spec.params[2].min).toBe(0);
    expect(parsed.spec.params[2].max).toBeGreaterThan(0.5);
  });

  it('normalizes overlong labels locally and validates density/caption fields', () => {
    expect(cleanDiagramLabel('  这是一段  非常长的标注文字用于测试截断  ', 12)).toBe('这是一段 非常长的标注…');
    expect(cleanDiagramLabel('短标注', 12)).toBe('短标注');
    const withCaption = parseDiagramSpec(JSON.stringify({
      version: 1,
      type: 'plot',
      title: '测试',
      caption: '看 r = {r} 时的变化',
      density: 'clean',
      params: [{ id: 'r', min: 1, max: 2, value: 1.5 }],
      elements: []
    }));
    expect(withCaption.ok).toBe(true);
    if (withCaption.ok) expect(withCaption.spec.caption).toBe('看 r = {r} 时的变化');
    expect(parseDiagramSpec(JSON.stringify({ version: 1, type: 'plot', density: 'dense', elements: [] }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec(JSON.stringify({ version: 1, type: 'plot', caption: 'r = {missing}', elements: [] }))).toMatchObject({ ok: false });
  });

  it('supports plot, graph, seq, regions and step visibility', () => {
    const plot = JSON.stringify({
      version: 1,
      type: 'plot',
      view: { xMin: 0, xMax: 1, yMin: 0, yMax: 1, grid: true, equalAspect: true },
      params: [
        { id: 'lo', min: 0, max: 5, value: 0, interactive: false },
        { id: 'hi', min: 0, max: 5, value: 5, interactive: false }
      ],
      elements: [
        { id: 'shade', kind: 'region', between: { top: 'x', bottom: 'x^2', from: 0, to: 1 }, fill: 'accent' },
        { id: 'slice', kind: 'region', betweenY: { left: 'y', right: 'sqrt(y)', from: 0, to: 1 }, fill: 'blue', opacity: 0.2 },
        { id: 'cells', kind: 'seq', items: [1, 3, 5, 7, 9, 11], lo: 'lo', hi: 'hi', mid: 2 }
      ],
      steps: [
        { label: '竖切', show: ['shade'], hide: ['slice'], params: { lo: 0, hi: 3 } },
        { label: '横切', show: ['slice'], hide: ['shade'], params: { lo: 0, hi: 5 }, hideLabels: true }
      ]
    });
    const parsed = parseDiagramSpec(plot);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.spec.elements).toHaveLength(3);
      expect(parsed.spec.steps[1].hideLabels).toBe(true);
    }

    const graph = JSON.stringify({
      version: 1,
      type: 'graph',
      elements: [
        { kind: 'edge', from: 'a', to: 'b', label: '流向', directed: true },
        { kind: 'node', id: 'a', x: 20, y: 50, label: '起点' },
        { kind: 'node', id: 'b', x: 80, y: 50, circle: true, shape: 'circle', label: '终点' }
      ]
    });
    expect(parseDiagramSpec(graph).ok).toBe(false); // circle is not allowed
    const graphOk = JSON.stringify({
      version: 1,
      type: 'graph',
      elements: [
        { kind: 'edge', from: 'a', to: 'b', label: '流向', directed: true },
        { kind: 'node', id: 'a', x: 20, y: 50, label: '起点' },
        { kind: 'node', id: 'b', x: 80, y: 50, shape: 'circle', label: '终点' }
      ]
    });
    const parsedGraph = parseDiagramSpec(graphOk);
    expect(parsedGraph.ok).toBe(true);
    if (parsedGraph.ok) expect(parsedGraph.spec.elements.map((el) => el.kind)).toEqual(['edge', 'node', 'node']);
  });

  it('accepts fill as a color alias on elements that only define color', () => {
    const parsed = parseDiagramSpec(JSON.stringify({
      version: 1,
      type: 'plot',
      elements: [
        { kind: 'vector', from: [0, 0], to: [1, 1], fill: 'blue' },
        { kind: 'bar', x: 0, y: 0, width: 1, height: 1, fill: 'green' },
        { kind: 'arrow', from: [0, 0], to: [1, 0], fill: 'orange' },
        { kind: 'point', x: 0, y: 0, fill: 'none' },
        { kind: 'line', from: [0, 0], to: [1, 1], color: 'red', fill: 'blue' },
        { kind: 'sector', cx: 0, cy: 0, r: 1, startAngle: 0, endAngle: 90, fill: 'purple' }
      ]
    }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.spec.elements.map((el) => el.color)).toEqual(['blue', 'green', 'orange', undefined, 'red', undefined]);
    expect(parsed.spec.elements[5]).toMatchObject({ kind: 'sector', fill: 'purple' });
    const graph = parseDiagramSpec(JSON.stringify({
      version: 1,
      type: 'graph',
      elements: [
        { kind: 'node', id: 'a', label: '起点', fill: 'accent' },
        { kind: 'edge', from: 'a', to: 'a', fill: 'red' }
      ]
    }));
    expect(graph.ok).toBe(true);
    if (graph.ok) expect(graph.spec.elements.map((el) => el.color)).toEqual(['accent', 'red']);
  });

  it('rejects unknown versions, unsupported primitives/props, external links, scripts and huge data', () => {
    const base = { version: 1, type: 'plot', elements: [] as unknown[] };
    expect(parseDiagramSpec(JSON.stringify({ ...base, version: 2 }))).toMatchObject({ ok: false, error: expect.stringContaining('版本') });
    expect(parseDiagramSpec(JSON.stringify({ ...base, elements: [{ kind: 'script', code: 'alert(1)' }] }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec(JSON.stringify({ ...base, elements: [{ kind: 'label', x: 0, y: 0, text: 'x', href: 'https://evil.example' }] }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec(JSON.stringify({ ...base, elements: [{ kind: 'point', x: 0, y: 0, label: '<img src=https://evil.example/x.png>' }] }))).toMatchObject({ ok: true }); // label stays plain text
    expect(parseDiagramSpec(JSON.stringify({ ...base, elements: [{ kind: 'line', from: [0, 0], to: [1, 1], color: 'url(https://evil.example)' }] }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec(JSON.stringify({ ...base, elements: [{ kind: 'curve', expr: 'fetch("https://evil.example")' }] }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec(JSON.stringify({ ...base, elements: [{ kind: 'label', x: 'process.exit(1)', y: 0, text: 'x' }] }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec(JSON.stringify({ ...base, elements: [{ kind: 'point', x: 1e9, y: 0 }] }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec(JSON.stringify({ ...base, elements: Array.from({ length: 80 }, () => ({ kind: 'point', x: 0, y: 0 })) }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec('{"version":1,"type":"plot","elements":[')).toMatchObject({ ok: false });
    expect(parseDiagramSpec('x'.repeat(DIAGRAM_MAX_CHARS + 1))).toMatchObject({ ok: false });
    expect(parseDiagramSpec(JSON.stringify({ ...base, steps: [{ label: 'x', hide: ['missing'] }] }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec(JSON.stringify({ version: 1, type: 'graph', elements: [{ kind: 'edge', from: 'a', to: 'b' }] }))).toMatchObject({ ok: false });
  });

  it('tolerates model-emitted style extras, numeric strings, aliases and missing optional scaffolding', () => {
    const ok = parseDiagramSpec(JSON.stringify({
      version: '1',
      view: { xMin: '-3', xMax: '3', yMin: '-2', yMax: '4', fontSize: 12 },
      params: [{ id: 'a', label: 'a', min: '0', max: '2', value: '1', step: '0.1' }],
      elements: [
        { kind: 'curve', expr: 'y = a*x**2', from: '-2', to: '2', stroke: 'blue', strokeWidth: 2.4, fontSize: 14 },
        { kind: 'region', between: { top: 'a*x^2', bottom: 0 }, fill: 'green', opacity: '0.2' },
        { kind: 'point', x: '1', y: '2', label: 'P', size: 5, fill: '#cf8a2f' },
        { kind: 'label', x: 0, y: 0, text: 'O', align: 'middle' },
        { kind: 'vectorField', expr: { x: '-y', y: 'x' }, cols: '6', rows: '6', scale: '0.8', arrowHead: 0.2, normalize: 'true', fill: 'purple' }
      ],
      steps: [{}]
    }));
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.spec.view).toMatchObject({ xMin: -3, xMax: 3 });
    expect(ok.spec.elements[0]).toMatchObject({ kind: 'curve', expr: 'a*x**2', color: 'blue' });
    expect(ok.spec.elements[1]).toMatchObject({ kind: 'region', between: { from: -3, to: 3 }, opacity: 0.2 });
    expect(ok.spec.elements[2]).toMatchObject({ kind: 'point', color: 'orange' });
    expect(ok.spec.elements[3]).toMatchObject({ kind: 'label', align: 'center' });
    expect(ok.spec.elements[4]).toMatchObject({ kind: 'vectorField', exprX: '-y', exprY: 'x', cols: 6, rows: 6, scale: 0.8, normalize: true, color: 'purple' });
    expect(ok.spec.steps[0].label).toBe('步骤 1');
    const inferred = parseDiagramSpec(JSON.stringify({
      elements: [{ kind: 'node', id: 'a', label: 'A' }, { kind: 'node', id: 'b', label: 'B' }, { kind: 'edge', from: 'a', to: 'b' }]
    }));
    expect(inferred.ok && inferred.spec.type).toBe('graph');
  });

  it('covers every 2D plot primitive, region/angle direction and step state through the SVG renderer', () => {
    const raw = {
      version: 1,
      type: 'plot',
      title: '2D 全图元矩阵',
      caption: '覆盖全部二维图元与正负方向。',
      view: { xMin: -4, xMax: 4, yMin: -3, yMax: 3 },
      params: [{ id: 'k', label: 'k', min: 0.5, max: 2, step: 0.1, value: 1 }],
      hideLabels: false,
      predict: '先看图',
      elements: [
        { kind: 'point', x: 1, y: 1, label: 'P', hollow: true },
        { kind: 'line', from: [-3, 2], to: [3, 2], dashed: true },
        { kind: 'arrow', from: [-3, -2], to: [-1, -2], label: '右' },
        { kind: 'line', from: [2, -2], to: [2, 2], arrow: 'both' },
        { kind: 'curve', id: 'c', expr: 'y=sin(k*x)', from: -3.14, to: 3.14, color: 'blue' },
        { kind: 'region', between: { top: 'k*x^2/4', bottom: '-1' }, fill: 'green', opacity: 0.2 },
        { kind: 'region', betweenY: { left: '-2', right: '2' }, fill: 'blue', opacity: 0.15 },
        { kind: 'region', points: [[-1, 0], [0, 1], [1, 0]], fill: 'orange' },
        { kind: 'sector', cx: -2, cy: 1, r: 1, startAngle: -45, endAngle: 45, fill: 'purple' },
        { kind: 'sector', cx: 2, cy: 1, r: 1, innerR: 0.4, startAngle: 180, endAngle: 270, fill: 'red' },
        { kind: 'arc', cx: 0, cy: 0, r: 1.5, startAngle: 0, endAngle: 180, color: 'blue' },
        { kind: 'label', x: 0, y: 2.5, text: 'k={k}', align: 'middle' },
        { kind: 'seq', items: ['2', '4', '6'], x: -1, y: -2.5, cellWidth: 0.5, cellHeight: 0.4, lo: 3, hi: 6, mid: 4 },
        { kind: 'vector', from: [0, 0], to: [2, 1], showComponents: true, label: 'v+' },
        { kind: 'vector', from: [0, 0], to: [-2, -1], color: 'orange', label: 'v-' },
        { kind: 'vectorField', exprX: '-y', exprY: 'x', xFrom: -2, xTo: 2, yFrom: -2, yTo: 2, cols: 5, rows: 5, scale: 0.6, normalize: true },
        { kind: 'bar', x: 2.8, y: 0, width: 0.3, height: 1.5, color: 'blue' },
        { kind: 'bar', x: 2.8, y: -1, width: 0.3, height: -0.8, color: 'orange' },
        { kind: 'matrix', rows: [[1, 'a'], [2, 'b']], x: -3, y: -2, cellWidth: 0.4, cellHeight: 0.3 },
        { kind: 'trace', expr: 'k*x^2/4', at: 1, tangent: true, from: -2, to: 2, color: 'red' }
      ],
      steps: [
        { label: '第一步', hide: ['c'] },
        { label: '第二步', show: ['c'], params: { k: 2 }, hideLabels: true }
      ]
    };
    const parsed = parseDiagramSpec(JSON.stringify(raw));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.spec.elements).toHaveLength(20);
    for (const stepIndex of [0, 1]) {
      const svg = renderDiagramSvgString(parsed.spec, { width: 520, height: 360, stepIndex, params: stepIndex === 1 ? { k: 2 } : { k: 1 } });
      expect(svg).toContain('<svg');
      expect(svg.length).toBeGreaterThan(2000);
      expect(svg).not.toContain('NaN');
      expect(svg).not.toContain('undefined');
      expect(svg).toContain('2D 全图元矩阵');
    }
    const withLabels = renderDiagramSvgString(parsed.spec, { width: 520, height: 360, stepIndex: 1, params: { k: 2 }, hideLabels: false });
    expect(withLabels).toContain('v+');
    expect(withLabels).toContain('k=2');
  });

  it('covers graph nodes/edges in both directions, cycles, states and explicit or auto layout', () => {
    const raw = {
      version: 1,
      type: 'graph',
      title: '关系图矩阵',
      elements: [
        { kind: 'node', id: 'a', label: '起点', shape: 'box', state: 'mastered', level: 0 },
        { kind: 'node', id: 'b', label: '中间', shape: 'circle', state: 'learning', level: 1 },
        { kind: 'node', id: 'c', label: '终点', state: 'weak', level: 2, x: 80, y: 20 },
        { kind: 'node', id: 'd', label: '另一支', x: 20, y: 80 },
        { kind: 'edge', from: 'a', to: 'b', label: '前置', directed: true, dashed: true },
        { kind: 'edge', from: 'b', to: 'c', label: '推出', directed: true },
        { kind: 'edge', from: 'c', to: 'd', label: '转回', directed: true },
        { kind: 'edge', from: 'd', to: 'a', label: '循环', directed: false }
      ]
    };
    const parsed = parseDiagramSpec(JSON.stringify(raw));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const svg = renderDiagramSvgString(parsed.spec, { width: 480, height: 330 });
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('undefined');
    for (const text of ['起点', '中间', '终点', '另一支', '前置', '推出', '转回', '循环']) expect(svg).toContain(text);
  });

  it('marks an unfinished diagram fence so streaming can show a placeholder', () => {
    const open = parseMarkdown('前文\n```lo-diagram\n{"version":1,"type":"plot","elements":[');
    expect(open.at(-1)).toMatchObject({ type: 'code', lang: 'lo-diagram', unclosed: true });
    const closed = parseMarkdown('```lo-diagram\n{"version":1}\n```');
    expect(closed[0]).toEqual({ type: 'code', lang: 'lo-diagram', code: '{"version":1}' });
    const normal = parseMarkdown('```ts\nconst x = 1;\n```');
    expect(normal[0]).toEqual({ type: 'code', lang: 'ts', code: 'const x = 1;' });
  });
});
