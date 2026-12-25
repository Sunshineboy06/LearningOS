import { describe, expect, it } from 'vitest';
import { compileMathExpression, evaluateMathExpression } from './expr';
import { buildDiagramScene, STATIC_DIAGRAM_THEME } from './engine2d';
import { parseDiagramSpec, layoutDiagramGraph } from '../diagram';
import { parseScene3DSpec } from '../scene3d';
import { renderDiagramSvgString } from '../diagram-static';
import { parseReadableHtml } from '../html-reader';
import { renderPrintableHtml } from '../print-html';

describe('visual/expr tolerant safe math compiler', () => {
  it('supports implicit multiplication, trig powers, abs bars and LaTeX macros', () => {
    expect(evaluateMathExpression('2x + 3', { x: 4 })).toBeCloseTo(11, 6);
    expect(evaluateMathExpression('2(x+1)(x-1)', { x: 3 })).toBeCloseTo(16, 6);
    expect(evaluateMathExpression('3pi', {})).toBeCloseTo(3 * Math.PI, 6);
    expect(evaluateMathExpression('2sin(pi/6)', {})).toBeCloseTo(1, 6);
    expect(evaluateMathExpression('sin^2(x) + cos^2(x)', { x: 1.23 })).toBeCloseTo(1, 6);
    expect(evaluateMathExpression('\\frac{x^2 + 1}{2}', { x: 3 })).toBeCloseTo(5, 6);
    expect(evaluateMathExpression('\\sqrt{x^2 + 9}', { x: 4 })).toBeCloseTo(5, 6);
    expect(evaluateMathExpression('|x - 5|', { x: 2 })).toBeCloseTo(3, 6);
    expect(evaluateMathExpression('2\\sin(\\theta)', { theta: Math.PI / 2 })).toBeCloseTo(2, 6);
    expect(evaluateMathExpression('2θ', { theta: 3 })).toBeCloseTo(6, 6);
    expect(evaluateMathExpression('$x² + 2x$', { x: 3 })).toBeCloseTo(15, 6);
  });

  it('keeps strict security boundaries against scripts and unknown identifiers', () => {
    expect(() => compileMathExpression('alert(1)', [])).toThrow();
    expect(() => compileMathExpression('constructor(1)', [])).toThrow();
    expect(() => compileMathExpression('window.location', [])).toThrow();
    expect(() => compileMathExpression('fetch("x")', [])).toThrow();
    expect(() => compileMathExpression('`${1}`', [])).toThrow();
    expect(() => compileMathExpression('unknownFn(x)', ['x'])).toThrow();
  });
});

describe('tolerant diagram & scene3d parsing and unified 2D engine', () => {
  it('parses JSON with comments, unquoted keys, single quotes and LaTeX/implicit math', () => {
    const raw = `{
      // 函数示意图
      version: 1,
      type: 'plot',
      title: "导数 f'(x)",
      elements: [
        { id: '主曲线', kind: 'curve', expr: '2x^2 - \\frac{1}{2}x', from: -2, to: 2, color: 'blue' },
        { id: '极值点', kind: 'point', x: 0.125, y: -0.03125, label: "f'(x)=0" }
      ],
      steps: [
        { label: '显示曲线', show: ['主曲线'] },
        { label: '标出极值', show: ['极值点'] }
      ]
    }`;
    const parsed = parseDiagramSpec(raw);
    expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true);
    if (!parsed.ok) return;
    // Non-ASCII IDs were remapped and steps remain linked.
    expect(parsed.spec.elements).toHaveLength(2);
    expect(parsed.spec.steps[0].show).toEqual([parsed.spec.elements[0].id]);
    expect(parsed.spec.steps[1].show).toEqual([parsed.spec.elements[1].id]);
    // Auto-inferred view frames the curve rather than defaulting to [-1, 1].
    expect(parsed.spec.view.xMin).toBeLessThan(-2);
    expect(parsed.spec.view.xMax).toBeGreaterThan(2);
    expect(parsed.spec.view.yMax).toBeGreaterThan(5);
  });

  it('clips asymptote discontinuities in 1/x so no slash crosses the canvas', () => {
    const parsed = parseDiagramSpec(JSON.stringify({
      version: 1,
      type: 'plot',
      view: { xMin: -4, xMax: 4, yMin: -4, yMax: 4 },
      elements: [{ kind: 'curve', expr: '1/x', from: -4, to: 4, color: 'blue' }]
    }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const scene = buildDiagramScene(parsed.spec, { width: 420, height: 300, theme: STATIC_DIAGRAM_THEME });
    const curvePolylines = scene.shapes.filter((s) => s.kind === 'polyline');
    expect(curvePolylines.length).toBeGreaterThanOrEqual(2);
  });

  it('lays out layered DAGs cleanly and separates bidirectional edges', () => {
    const pos = layoutDiagramGraph(
      [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
      [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'a', to: 'c' }, { from: 'c', to: 'd' }]
    );
    // Longest path: a (0) -> b (1) -> c (2) -> d (3), y decreases top-to-bottom.
    expect(pos.get('a')!.y).toBeGreaterThan(pos.get('b')!.y);
    expect(pos.get('b')!.y).toBeGreaterThan(pos.get('c')!.y);
    expect(pos.get('c')!.y).toBeGreaterThan(pos.get('d')!.y);

    const parsed = parseDiagramSpec(JSON.stringify({
      type: 'graph',
      elements: [
        { kind: 'node', id: 'a', label: 'A' },
        { kind: 'node', id: 'b', label: 'B' },
        { kind: 'edge', from: 'a', to: 'b', directed: true, label: '正' },
        { kind: 'edge', from: 'b', to: 'a', directed: true, label: '反' }
      ]
    }));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const scene = buildDiagramScene(parsed.spec, { theme: STATIC_DIAGRAM_THEME });
    expect(scene.shapes.filter((s) => s.kind === 'path').length).toBe(2);
    const svg = renderDiagramSvgString(parsed.spec);
    expect(svg).toContain('<path');
    expect(svg).not.toContain('NaN');
  });

  it('supports Chinese IDs and implicit multiplication in 3D scenes', () => {
    const parsed = parseScene3DSpec(JSON.stringify({
      version: 1,
      title: '抛物面',
      elements: [
        { id: '曲面', kind: 'surface', expr: '2x^2 + 2y^2', xFrom: -1, xTo: 1, yFrom: -1, yTo: 1 }
      ],
      steps: [{ label: '展示曲面', show: ['曲面'] }]
    }));
    expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.spec.steps[0].show).toEqual([parsed.spec.elements[0].id]);
  });

  it('supports block-level HTML figure JSON containing apostrophes like f\'(x)', async () => {
    const html = `<article class="lo-doc">
      <section class="lo-section">
        <h2>导数图像</h2>
        <figure class="lo-figure" data-lo-kind="diagram">
          <pre class="lo-figure-spec">{"version":1,"type":"plot","title":"导数 f'(x)","elements":[{"kind":"curve","expr":"2x","from":-2,"to":2,"label":"f'(x)=2x"}]}</pre>
        </figure>
      </section>
    </article>`;
    const parsed = parseReadableHtml(html);
    const serialized = parsed.html;
    expect(serialized).toContain('data-lo-diagram=');
    const printable = await renderPrintableHtml('', html, '导数讲义');
    expect(printable).toContain('<svg');
    expect(printable).toContain("f'(x)");
    expect(printable).not.toContain('图形数据无效');
  });
});
