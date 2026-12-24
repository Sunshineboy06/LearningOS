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
    const dense = parseDiagramSpec(JSON.stringify({ version: 1, type: 'plot', density: 'dense', elements: [] }));
    expect(dense.ok).toBe(true);
    if (dense.ok) expect(dense.spec.density).toBe('detailed');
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
    const lenientGraph = parseDiagramSpec(graph);
    expect(lenientGraph.ok).toBe(true); // harmless unknown presentation keys are ignored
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
    expect(parseDiagramSpec(JSON.stringify({ ...base, type: 'graph', elements: [{ kind: 'node', id: 'a', label: 'A', onclick: 'alert(1)' }] }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec(JSON.stringify({ ...base, elements: [{ kind: 'point', x: 0, y: 0, label: '<img src=https://evil.example/x.png>' }] }))).toMatchObject({ ok: true }); // label stays plain text
    expect(parseDiagramSpec(JSON.stringify({ ...base, elements: [{ kind: 'line', from: [0, 0], to: [1, 1], color: 'url(https://evil.example)' }] }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec(JSON.stringify({ ...base, elements: [{ kind: 'curve', expr: 'fetch("https://evil.example")' }] }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec(JSON.stringify({ ...base, elements: [{ kind: 'label', x: 'process.exit(1)', y: 0, text: 'x' }] }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec(JSON.stringify({ ...base, elements: [{ kind: 'point', x: 1e9, y: 0 }] }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec(JSON.stringify({ ...base, elements: Array.from({ length: 80 }, () => ({ kind: 'point', x: 0, y: 0 })) }))).toMatchObject({ ok: false });
    expect(parseDiagramSpec('{"version":1,"type":"plot","elements":[')).toMatchObject({ ok: false });
    expect(parseDiagramSpec('x'.repeat(DIAGRAM_MAX_CHARS + 1))).toMatchObject({ ok: false });
    const danglingStep = parseDiagramSpec(JSON.stringify({ ...base, steps: [{ label: 'x', hide: ['missing'] }] }));
    expect(danglingStep.ok).toBe(true);
    if (danglingStep.ok) expect(danglingStep.spec.steps[0].hide).toBeUndefined();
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

  it('normalizes region boundary arrays, top-level ranges and shorthand top/bottom shapes', () => {
    const arrayShape = parseDiagramSpec(JSON.stringify({
      version: 1,
      type: 'plot',
      view: { xMin: -2.8, xMax: 2.2, yMin: -1.2, yMax: 4.4, equalAspect: true },
      elements: [
        { id: 'region', kind: 'region', between: [{ expr: 'x^2' }, { expr: '2-x' }], from: -2, to: 1, fill: 'accent', opacity: 0.22 },
        { id: 'parabola', kind: 'curve', expr: 'x^2', from: -2.4, to: 2, color: 'blue' },
        { id: 'line', kind: 'curve', expr: '2-x', from: -2.4, to: 2, color: 'orange' }
      ],
      steps: [{ label: '只看曲线', hide: ['region'] }, { label: '显示区域', show: ['region'] }]
    }));
    expect(arrayShape.ok).toBe(true);
    if (!arrayShape.ok) return;
    expect(arrayShape.spec.elements[0]).toMatchObject({
      kind: 'region',
      between: { top: '2-x', bottom: 'x^2', from: -2, to: 1 },
      fill: 'accent',
      opacity: 0.22
    });
    const svg = renderDiagramSvgString(arrayShape.spec, { width: 420, height: 300 });
    expect(svg).toContain('<svg');
    expect(svg).not.toContain('NaN');

    const shorthand = parseDiagramSpec(JSON.stringify({
      version: 1,
      type: 'plot',
      elements: [
        { kind: 'region', top: 'y=2-x', bottom: 'y = x^2', xFrom: -2, xTo: 1, fill: 'accent' },
        { kind: 'region', between: { upper: { expr: '2-x' }, lower: { expr: 'x^2' }, from: '-2', to: '1' }, fill: 'blue' },
        { kind: 'region', betweenY: [{ expr: 'y' }, { expr: 'sqrt(y)' }], yFrom: 0, yTo: 1, fill: 'green' }
      ]
    }));
    expect(shorthand.ok).toBe(true);
    if (!shorthand.ok) return;
    expect(shorthand.spec.elements[0]).toMatchObject({ between: { top: '2-x', bottom: 'x^2', from: -2, to: 1 } });
    expect(shorthand.spec.elements[1]).toMatchObject({ between: { top: '2-x', bottom: 'x^2', from: '-2', to: '1' } });
    expect(shorthand.spec.elements[2]).toMatchObject({ betweenY: { left: 'y', right: 'sqrt(y)', from: 0, to: 1 } });
  });

  it('supports parametric curves written as expr {x, y} with parameter t', () => {
    const raw = {
      version: 1,
      type: 'plot',
      title: '斜抛运动轨迹',
      view: { xMin: -1, xMax: 46, yMin: -1, yMax: 22 },
      params: [{ id: 'theta', label: '抛射角 θ', min: 15, max: 75, step: 1, value: 45 }],
      elements: [{
        id: 'traj',
        kind: 'curve',
        expr: {
          x: '(400/9.8)*sind(2*theta)*t',
          y: '(400/9.8)*sind(theta)^2*4*t*(1-t)'
        },
        from: 0,
        to: 1,
        color: 'blue',
        width: 2.4,
        label: '轨迹'
      }]
    };
    const ok = parseDiagramSpec(JSON.stringify(raw));
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.spec.elements[0]).toMatchObject({
      kind: 'curve',
      exprX: '(400/9.8)*sind(2*theta)*t',
      expr: '(400/9.8)*sind(theta)^2*4*t*(1-t)',
      from: 0,
      to: 1
    });
    const svg = renderDiagramSvgString(ok.spec, { width: 420, height: 300 });
    expect(svg).toContain('<svg');
    expect(svg).toContain('<polyline');
    expect(svg).toContain('轨迹');
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('undefined');

    expect(parseDiagramSpec(JSON.stringify({ ...raw, elements: [{ kind: 'curve', expr: { x: 'alert(1)', y: 't' } }] })).ok).toBe(false);
    expect(parseDiagramSpec(JSON.stringify({ ...raw, elements: [{ kind: 'curve', expr: { x: 't' } }] })).ok).toBe(false);
  });

  it('supports parameter animation configs with defaults and rejects invalid targets', () => {
    const raw = {
      version: 1,
      type: 'plot',
      view: { xMin: -2, xMax: 2, yMin: -2, yMax: 2 },
      params: [{ id: 'theta', label: '角度 θ', min: 0, max: 360, step: 1, value: 0 }],
      elements: [
        { kind: 'point', x: 'cosd(theta)', y: 'sind(theta)', label: '粒子' },
        { kind: 'arc', cx: 0, cy: 0, r: 1, startAngle: 0, endAngle: 'theta', color: 'blue' }
      ],
      animation: { param: 'theta', from: '0', to: '360', duration: '4000', loop: 'true', autoplay: 'true', ease: 'linear' }
    };
    const ok = parseDiagramSpec(JSON.stringify(raw));
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.spec.animation).toMatchObject({
      param: 'theta', from: 0, to: 360, duration: 4000, loop: true, autoplay: true, ease: 'linear'
    });
    const svg = renderDiagramSvgString(ok.spec, { width: 360, height: 260, params: { theta: 90 } });
    expect(svg).toContain('<svg');
    expect(svg).not.toContain('NaN');

    const defaults = parseDiagramSpec(JSON.stringify({ ...raw, animation: { param: 'theta' } }));
    expect(defaults.ok).toBe(true);
    if (defaults.ok) {
      expect(defaults.spec.animation).toMatchObject({ from: 0, to: 360, duration: 4000, loop: true, autoplay: true, ease: 'linear' });
    }
    expect(parseDiagramSpec(JSON.stringify({ ...raw, animation: { param: 'missing' } })).ok).toBe(false);
    expect(parseDiagramSpec(JSON.stringify({ ...raw, animation: { param: 'theta', from: 1, to: 1 } })).ok).toBe(false);
    expect(parseDiagramSpec(JSON.stringify({ ...raw, animation: { param: 'theta', ease: 'bounce' } })).ok).toBe(false);
    expect(parseDiagramSpec(JSON.stringify({ ...raw, animation: { param: 'theta', script: 'x' } })).ok).toBe(false);
  });

  it('accepts xFrom/xTo range aliases on curve and trace elements', () => {
    const raw = {
      version: 1,
      type: 'plot',
      title: '一端固定一端自由的驻波',
      view: { xMin: -0.3, xMax: 4.3, yMin: -1.6, yMax: 1.6 },
      params: [{ id: 'n', label: '谐波 n', min: 1, max: 3, step: 1, value: 1 }],
      elements: [
        { id: 'axis', kind: 'line', from: [0, 0], to: [4, 0], color: 'gray', dashed: true },
        { id: 'wave', kind: 'curve', expr: 'sin((2*n-1)*pi*x/8)', xFrom: 0, xTo: 4, color: 'blue' },
        { id: 'probe', kind: 'trace', expr: 'sin((2*n-1)*pi*x/8)', at: 1, xFrom: 0, xTo: 4, tangent: true },
        { id: 'antinode', kind: 'point', x: 4, y: 'sin((2*n-1)*pi/2)', label: '波腹', color: 'red' }
      ],
      steps: [
        { label: 'n=1：基波', params: { n: 1 } },
        { label: 'n=2：多一个波节', params: { n: 2 } }
      ]
    };
    const ok = parseDiagramSpec(JSON.stringify(raw));
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.spec.elements[1]).toMatchObject({ kind: 'curve', from: 0, to: 4 });
    expect(ok.spec.elements[2]).toMatchObject({ kind: 'trace', from: 0, to: 4 });
    for (const stepIndex of [0, 1]) {
      const svg = renderDiagramSvgString(ok.spec, { width: 520, height: 300, stepIndex, params: { n: stepIndex + 1 } });
      expect(svg).toContain('<svg');
      expect(svg).not.toContain('NaN');
    }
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

  it('binds x in line/vector endpoint expressions to the endpoint own x coordinate (tangent line)', () => {
    const ok = parseDiagramSpec(JSON.stringify({
      version: 1, type: 'plot',
      view: { xMin: -2.6, xMax: 2.6, yMin: -6.5, yMax: 6.5 },
      params: [{ id: 'a', label: '切点横坐标 a', min: -2, max: 2, step: 0.05, value: 1.4 }],
      elements: [
        { id: 'curve', kind: 'curve', expr: 'x^3-3*x', from: -2.4, to: 2.4 },
        {
          id: 'tangent', kind: 'line',
          from: ['a-1.1', '(a^3-3*a)+(3*a^2-3)*(x-a)'],
          to: ['a+1.1', '(a^3-3*a)+(3*a^2-3)*(x-a)'],
          color: 'orange'
        }
      ]
    }));
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    const line = ok.spec.elements[1];
    expect(line.kind).toBe('line');
    if (line.kind !== 'line') return;
    expect(evaluateDiagramExpression(String(line.from[1]), { a: 2 })).toBeCloseTo((8 - 6) + (12 - 3) * (0.9 - 2), 6);
    expect(evaluateDiagramExpression(String(line.to[1]), { a: 2 })).toBeCloseTo((8 - 6) + (12 - 3) * (3.1 - 2), 6);
    const svg = renderDiagramSvgString(ok.spec, { width: 520, height: 360 });
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('undefined');
  });

  it('tolerates unquoted arithmetic expressions, point.at aliases and trailing commas from model output', () => {
    const raw = `{
      "version": 1,
      "type": "plot",
      "title": "凸透镜成像光路",
      "caption": "物体在 2f 以外，两条特殊光线（平行于主光轴的光线经透镜后过焦点；过光心的光线方向不变）相交于透镜另一侧，成倒立、缩小的实像，像距 f<v<2f。",
      "density": "clean",
      "view": {"xMin":-6.5,"xMax":6.5,"yMin":-3.2,"yMax":3.2,"xLabel":"主光轴","equalAspect":true},
      "params": [{"id":"u","label":"物距 u","min":3.2,"max":5.6,"step":0.1,"value":4.5},{"id":"h","label":"物高 h","min":0.6,"max":1.6,"step":0.1,"value":1.2}],
      "elements": [
        {"kind":"line","from":[-6.2,0],"to":[6.2,0],"color":"gray","width":1.2,"dashed":true},
        {"kind":"line","from":[0,-2.6],"to":[0,2.6],"color":"gray","width":1.6},
        {"kind":"arrow","from":[-u,0],"to":[-u,"h"],"color":"blue","width":2.4,"label":"物"},
        {"kind":"point","at":[-2,0],"color":"gray","size":4},
        {"kind":"point","at":[2,0],"color":"gray","size":4},
        {"kind":"label","x":-2,"y":-0.35,"text":"F"},
        {"kind":"label","x":2,"y":-0.35,"text":"F'"},
        {"kind":"point","at":[-4,0],"color":"gray","size":4},
        {"kind":"point","at":[4,0],"color":"gray","size":4},
        {"kind":"label","x":-4,"y":-0.35,"text":"2F"},
        {"kind":"label","x":4,"y":-0.35,"text":"2F'"},
        {"kind":"line","from":[-u,"h"],"to":[0,"h"],"color":"orange","width":2},
        {"kind":"line","from":[0,"h"],"to":[2,0],"color":"orange","width":2},
        {"kind":"line","from":[2,0],"to":[6.2,"-h*2/(u-2)"],"color":"orange","width":2,"dashed":true},
        {"kind":"line","from":[-u,"h"],"to":[6.2,"-h*6.2/u"],"color":"green","width":2},
        {"kind":"arrow","from":[0,0],"to":["2*u/(u-2)",0],"color":"red","width":2.2},
        {"kind":"arrow","from":["2*u/(u-2)",0],"to":["2*u/(u-2)","-h*2/(u-2)"],"color":"red","width":2.4,"label":"像"},
        {"kind":"label","x":-u/2,"y":-0.4,"text":"u = {u}"},
        {"kind":"label","x":"u/(u-2)","y":-0.4,"text":"v = {2*u/(u-2)}"},
        {"kind":"label","x":-1,"y":0.35,"text":"f"},
        {"kind":"label","x":1,"y":0.35,"text":"f"}
      ]
    }`;
    const parsed = parseDiagramSpec(raw);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.spec.elements.find((el) => el.kind === 'point')).toMatchObject({ kind: 'point', x: -2, y: 0 });
    expect(parsed.spec.elements.find((el) => el.kind === 'line' && el.label === '物')).toMatchObject({
      kind: 'line', from: ['-u', 0], to: ['-u', 'h']
    });
    expect(parsed.spec.elements.find((el) => el.kind === 'label' && el.text === 'u = {u}')).toMatchObject({ kind: 'label', x: '-u/2' });
    for (const params of [{ u: 4.5, h: 1.2 }, { u: 5.6, h: 0.6 }]) {
      const svg = renderDiagramSvgString(parsed.spec, { width: 560, height: 360, params });
      expect(svg).toContain('凸透镜成像光路');
      expect(svg).not.toContain('NaN');
      expect(svg).not.toContain('undefined');
    }
    expect(parseDiagramSpec('{"version":1,"type":"plot","elements":[{"kind":"point","at":[0,0],},],}').ok).toBe(true);
    expect(parseDiagramSpec('{bad json').ok).toBe(false);
  });

  it('normalizes common model field aliases, graph nodes/edges shortcuts and salvages one broken element', () => {
    const loose = parseDiagramSpec(JSON.stringify({
      title: '斜面受力示意',
      view: { xRange: [-6, 6], yRange: [-4, 4], equalAspect: 'equal' },
      params: [{ name: 'theta', label: '倾角', range: [10, 60], default: 30, increment: 5 }],
      items: [
        { kind: 'function', f: '0.5*x', xMin: -5, xMax: 5, color: '#3d7fb4', strokeWidth: '2.5', smooth: true },
        { kind: 'line', start: [0, 0], end: [4, 2], fillColor: 'blue', arrow: true },
        { kind: 'dot', pos: { x: 1, y: 2 }, label: 'P' },
        { kind: 'text', at: [2, 1], content: 'F' },
        { kind: 'arc', center: [0, 0], radius: 2, start: 0, end: 90 },
        { kind: 'field', formula: '(-y, x)', xMin: -2, xMax: 2, yMin: -2, yMax: 2, nx: 5, ny: 5 },
        { kind: 'triangle', points: [[0, 0], [1, 0], [0, 1]] },
        { kind: 'point', x: 'unknownVar', y: 0 }
      ],
      steps: [{ title: '开始', show: 'curve', params: { missing: 2 } }]
    }));
    expect(loose.ok, loose.ok ? '' : loose.error).toBe(true);
    if (!loose.ok) return;
    expect(loose.spec.view).toMatchObject({ xMin: -6, xMax: 6, yMin: -4, yMax: 4, equalAspect: true });
    expect(loose.spec.params[0]).toMatchObject({ id: 'theta', label: '倾角', min: 10, max: 60, value: 30, step: 5 });
    expect(loose.spec.elements.map((el) => el.kind)).toEqual(['curve', 'line', 'point', 'label', 'arc', 'vectorField', 'region']);
    expect(loose.spec.elements[0]).toMatchObject({ kind: 'curve', expr: '0.5*x', from: -5, to: 5, color: 'blue' });
    expect(loose.spec.elements[1]).toMatchObject({ kind: 'line', from: [0, 0], to: [4, 2], color: 'blue', arrow: true });
    expect(loose.spec.elements[4]).toMatchObject({ kind: 'arc', cx: 0, cy: 0, r: 2, startAngle: 0, endAngle: 90 });
    expect(loose.spec.elements[5]).toMatchObject({ kind: 'vectorField', exprX: '-y', exprY: 'x', cols: 5, rows: 5 });
    expect(loose.spec.steps[0]).toMatchObject({ label: '开始' });
    expect(loose.spec.steps[0].show).toBeUndefined();
    const svg = renderDiagramSvgString(loose.spec, { width: 520, height: 360, params: { theta: 30 } });
    expect(svg).toContain('斜面受力示意');
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('undefined');

    const graph = parseDiagramSpec(JSON.stringify({
      type: 'flowchart',
      nodes: [{ name: '极限' }, { id: 'b', label: '导数' }, { id: 'c', label: '坏节点', state: 'done' }],
      edges: [{ source: '极限', target: 'b' }, { from: 'b', to: 'c', label: '前置' }]
    }));
    expect(graph.ok).toBe(true);
    if (!graph.ok) return;
    expect(graph.spec.type).toBe('graph');
    expect(graph.spec.elements.map((el) => el.kind)).toEqual(['node', 'node', 'edge']);
    expect(graph.spec.elements[2]).toMatchObject({ kind: 'edge', from: 'n1', to: 'b' });

    const plainGraph = parseDiagramSpec(JSON.stringify({
      type: 'graph',
      elements: [{ id: 'a', label: '极限' }, { id: 'b', label: '导数' }, { from: 'a', to: 'b', directed: true }]
    }));
    expect(plainGraph.ok).toBe(true);
    if (plainGraph.ok) expect(plainGraph.spec.elements.map((el) => el.kind)).toEqual(['node', 'node', 'edge']);

    const circle = parseDiagramSpec(JSON.stringify({
      version: 1, type: 'plot',
      elements: [{ kind: 'circle', cx: 0, cy: 0, r: 2, color: 'blue' }]
    }));
    expect(circle.ok).toBe(true);
    if (circle.ok) expect(circle.spec.elements[0]).toMatchObject({ kind: 'arc', startAngle: 0, endAngle: 360 });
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
