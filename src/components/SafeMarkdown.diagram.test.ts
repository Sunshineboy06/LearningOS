import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { DIAGRAM_FORMAT_EXAMPLE, DIAGRAM_MAX_CHARS, SCENE3D_FORMAT_EXAMPLE, parseDiagramSpec } from '../lib';
import SafeMarkdown from './SafeMarkdown.svelte';

let app: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

function render(source: string, opts: { diagrams?: boolean; streaming?: boolean } = {}) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(SafeMarkdown, {
    target: document.body,
    props: { source, diagrams: opts.diagrams ?? true, streaming: opts.streaming ?? false }
  });
  flushSync();
}

const wait = async (check: () => void) => {
  const deadline = Date.now() + 2000;
  for (;;) {
    try {
      check();
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
      flushSync();
    }
  }
};

const waitForElement = async <T extends Element>(selector: string): Promise<T> => {
  let found: T | null = null;
  await wait(() => {
    found = document.querySelector<T>(selector);
    expect(found).not.toBeNull();
  });
  return found!;
};

describe('SafeMarkdown diagrams (G1/G3/G4)', () => {
  it('renders a valid versioned diagram locally with params, steps, labels and zoom', async () => {
    render(`前文解释。\n\n\`\`\`lo-diagram\n${DIAGRAM_FORMAT_EXAMPLE}\n\`\`\`\n\n后文继续解释。`);
    await wait(() => expect(document.querySelector('.diagram-block')).not.toBeNull());
    expect(document.body.textContent).toContain('前文解释');
    expect(document.body.textContent).toContain('后文继续解释');
    expect(document.querySelector('.diagram-svg')).not.toBeNull();
    expect(document.body.textContent).toContain('极坐标面积元');
    expect(document.body.textContent).toContain('半径 r = 1.5');

    const slider = document.querySelector<HTMLInputElement>('.diagram-param input[type="range"]')!;
    expect(slider).not.toBeNull();
    slider.value = '3';
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(document.body.textContent).toContain('半径 r = 3');

    // Steps change labels and hidden-annotation state.
    const next = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-btn')).find((b) => b.textContent?.trim() === '下一步');
    expect(next).toBeTruthy();
    next!.click();
    flushSync();
    expect(document.body.textContent).toContain('第 2/2 步');
    expect(document.body.textContent).toContain('半径加倍');
    const hide = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-btn')).find((b) => b.textContent?.trim() === '隐藏标注');
    expect(hide).toBeTruthy();
    hide!.click();
    flushSync();
    expect(document.body.textContent).toContain('揭晓标注');
    expect(document.body.textContent).toContain('？');

    // Zoom overlay opens and closes without replacing the reading content.
    const zoom = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-btn')).find((b) => b.textContent?.trim() === '放大');
    zoom!.click();
    flushSync();
    expect(document.querySelector('.diagram-zoom-layer')).not.toBeNull();
    const close = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-zoom-layer .diagram-btn')).find((b) => b.textContent?.trim() === '关闭');
    close!.click();
    flushSync();
    expect(document.querySelector('.diagram-zoom-layer')).toBeNull();
  });

  it('shows a placeholder while a diagram fence is still streaming, then draws once complete', async () => {
    render('解释\n```lo-diagram\n{"version":1,"type":"plot","elements":[{"kind":"point","x":0,"y":0}]', { streaming: true });
    expect(document.body.textContent).toContain('正在绘制图形…');
    expect(document.querySelector('.md-diagram-source')).toBeNull();
    render(`解释\n\`\`\`lo-diagram\n${JSON.stringify({ version: 1, type: 'plot', title: '完成后', elements: [{ kind: 'point', x: 0, y: 0, label: '原点' }] })}\n\`\`\``, { streaming: true });
    await wait(() => expect(document.querySelector('.diagram-block')).not.toBeNull());
    expect(document.body.textContent).toContain('完成后');
    expect(document.body.textContent).toContain('原点');
  });

  it('falls back to an explanation and expandable source for truncated, invalid, unknown-version and unsafe data', async () => {
    render('其他回答 **保留** 与 $x^2$\n```lo-diagram\n{"version":1,"type":"plot","elements":[');
    expect(document.body.textContent).toContain('其他回答');
    expect(document.body.textContent).toContain('这张图暂时无法显示');
    expect(document.querySelector('.md-diagram-source')).not.toBeNull();
    expect(document.querySelector('pre')?.textContent).toContain('"version":1');
    expect(document.body.textContent).toContain('保留');

    render('正文\n```lo-diagram\n' + JSON.stringify({ version: 9, type: 'plot', elements: [] }) + '\n```');
    expect(document.body.textContent).toContain('不支持的图形版本');
    expect(document.body.textContent).toContain('查看绘图源码');

    render('正文\n```lo-diagram\n' + JSON.stringify({
      version: 1,
      type: 'plot',
      elements: [{ kind: 'label', x: 0, y: 0, text: '<img src="https://evil.example/x.png" onerror="alert(1)">', href: 'https://evil.example' }]
    }) + '\n```');
    expect(document.body.textContent).toContain('不允许的属性 href');
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('.diagram-svg')).toBeNull();

    render('正文\n```lo-diagram\n' + JSON.stringify({
      version: 1,
      type: 'plot',
      elements: [{ kind: 'label', x: 0, y: 0, text: '<script>alert(1)</script>' }]
    }) + '\n```');
    // Text is rendered as an escaped SVG text node; no script element is ever created.
    expect(document.querySelector('script')).toBeNull();
    await wait(() => expect(document.querySelector('.diagram-block')).not.toBeNull());
    expect(document.querySelector('.diagram-svg')?.textContent).toContain('<script>alert(1)</script>');

    render('正文\n```lo-diagram\n' + 'x'.repeat(DIAGRAM_MAX_CHARS + 10) + '\n```');
    expect(document.body.textContent).toContain('超过大小限制');

    // Ordinary code blocks remain readable and copyable.
    render('正文\n```ts\nconst x = 1;\n```');
    expect(document.body.textContent).toContain('const x = 1;');
    expect(document.querySelector('.md-code-copy')).not.toBeNull();

    // Imported/ordinary content without the teaching flag keeps its original code-block behavior.
    render(`正文\n\`\`\`lo-diagram\n${DIAGRAM_FORMAT_EXAMPLE}\n\`\`\``, { diagrams: false });
    expect(document.body.textContent).toContain('lo-diagram');
    expect(document.querySelector('.diagram-block')).toBeNull();
  });

  it('defaults to clean labels, folds step details, exposes ticks on demand and avoids label overlap', async () => {
    const spec = {
      version: 1,
      type: 'plot',
      title: '清爽图',
      caption: '看两条线的位置关系。',
      density: 'clean',
      view: { xMin: 0, xMax: 10, yMin: 0, yMax: 10, xLabel: 'x', yLabel: 'y' },
      elements: [
        { kind: 'label', x: 5, y: 5, text: '重叠甲' },
        { kind: 'label', x: 5, y: 5, text: '重叠乙' },
        { kind: 'point', x: 2, y: 8, label: '这是一条非常非常非常非常非常非常长的标注文字' },
        { kind: 'point', x: 1, y: 1, label: 'p1' },
        { kind: 'point', x: 3, y: 1, label: 'p2' },
        { kind: 'point', x: 7, y: 1, label: 'p3' },
        { kind: 'point', x: 9, y: 1, label: 'p4' },
        { kind: 'point', x: 1, y: 9, label: 'p5' },
        { kind: 'point', x: 9, y: 9, label: 'p6' }
      ],
      steps: [{ label: '第一步：观察交点', detail: '这是默认折叠的步骤说明。' }]
    };
    render('正文\n```lo-diagram\n' + JSON.stringify(spec) + '\n```');
    await wait(() => expect(document.querySelector('.diagram-block')).not.toBeNull());
    expect(document.body.textContent).toContain('看两条线的位置关系');

    const detail = document.querySelector<HTMLDetailsElement>('.diagram-step-detail');
    expect(detail?.tagName).toBe('DETAILS');
    expect(detail?.open).toBe(false);
    expect(detail?.textContent).toContain('这是默认折叠的步骤说明');

    const svg = document.querySelector('.diagram-svg')!;
    expect(svg.textContent).not.toContain('7.5');
    const tickButton = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-btn')).find((b) => b.textContent?.trim() === '显示刻度');
    expect(tickButton).toBeTruthy();
    tickButton!.click();
    flushSync();
    expect(svg.textContent).toContain('7.5');
    expect(document.body.textContent).toContain('隐藏刻度');

    const longText = Array.from(svg.querySelectorAll('text')).find((node) => node.firstChild?.textContent?.endsWith('…'));
    expect(longText).toBeTruthy();
    expect(Array.from(longText!.firstChild?.textContent ?? '')).toHaveLength(18);
    expect(longText!.querySelector('title')?.textContent).toContain('非常非常非常非常非常非常长');

    const expand = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-btn')).find((b) => b.textContent?.includes('显示全部标注（+3）'));
    expect(expand).toBeTruthy();
    expect(svg.textContent).not.toContain('p4');
    expand!.click();
    flushSync();
    expect(svg.textContent).toContain('p4');
    expect(svg.textContent).toContain('p6');

    const labelNode = (value: string) => Array.from(svg.querySelectorAll('text')).find((node) => node.firstChild?.textContent === value);
    const a = labelNode('重叠甲');
    const b = labelNode('重叠乙');
    expect(a && b).toBeTruthy();
    expect(`${a!.getAttribute('x')},${a!.getAttribute('y')}`).not.toBe(`${b!.getAttribute('x')},${b!.getAttribute('y')}`);
  });

  it('rejects invalid diagram specs through the shared parser', () => {
    expect(parseDiagramSpec(DIAGRAM_FORMAT_EXAMPLE).ok).toBe(true);
    const corrected = parseDiagramSpec(JSON.stringify({ version: 1, type: 'plot', elements: [{ kind: 'node', id: 'a', label: 'x' }] }));
    expect(corrected.ok).toBe(true);
    if (corrected.ok) expect(corrected.spec.type).toBe('graph');
    expect(parseDiagramSpec(JSON.stringify({ version: 1, type: 'plot', elements: [{ kind: 'curve', expr: 'alert(1)' }] })).ok).toBe(false);
    expect(parseDiagramSpec(JSON.stringify({ version: 1, type: 'graph', elements: [{ kind: 'node', id: 'a' }] })).ok).toBe(true);
  });

  it('lazily renders a lo-scene3d block with views, steps and a safe static fallback', async () => {
    render(`看图前。\n\n\`\`\`lo-scene3d\n${SCENE3D_FORMAT_EXAMPLE}\n\`\`\`\n\n看图后。`);
    await wait(() => expect(document.querySelector('.scene-block')).not.toBeNull());
    expect(document.body.textContent).toContain('看图前');
    expect(document.body.textContent).toContain('看图后');
    expect(document.body.textContent).toContain('抛物面与平面围成的区域');
    expect(document.body.textContent).toContain('俯视投影');
    expect(document.body.textContent).toContain('正面');
    // happy-dom has no Canvas 2D context: the component falls back to a local data-URI SVG image.
    const image = await waitForElement<HTMLImageElement>('.scene-fallback');
    expect(image.src.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(decodeURIComponent(image.src)).toContain('<svg');
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('a[href]')).toBeNull();

    const next = Array.from(document.querySelectorAll<HTMLButtonElement>('.scene-btn')).find((b) => b.textContent?.trim() === '下一步');
    expect(next).toBeTruthy();
    next!.click();
    flushSync();
    expect(document.body.textContent).toContain('第 2/2 步');

    const hide = Array.from(document.querySelectorAll<HTMLButtonElement>('.scene-btn')).find((b) => b.textContent?.trim() === '隐藏标注');
    expect(hide).toBeTruthy();
    hide!.click();
    flushSync();
    expect(document.body.textContent).toContain('显示标注');
  });

  it('keeps streaming placeholders and safe fallback sources for lo-scene3d', async () => {
    render('解释\n```lo-scene3d\n{"version":1,"elements":[', { streaming: true });
    expect(document.body.textContent).toContain('正在准备三维场景…');
    expect(document.querySelector('.md-diagram-source')).toBeNull();

    render('正文\n```lo-scene3d\n{"version":1,"elements":[{"kind":"point","at":[0,0,0],"script":"x"}]}\n```');
    expect(document.body.textContent).toContain('这个三维场景暂时无法显示');
    expect(document.body.textContent).toContain('查看绘图源码');
    expect(document.querySelector('.scene-block')).toBeNull();
    expect(document.querySelector('script')).toBeNull();

    render(`正文\n\`\`\`lo-scene3d\n${SCENE3D_FORMAT_EXAMPLE}\n\`\`\``, { diagrams: false });
    expect(document.body.textContent).toContain('lo-scene3d');
    expect(document.querySelector('.scene-block')).toBeNull();
  });

  it('shows projectile steps, sliders and the trajectory when advancing from the velocity-decomposition step', async () => {
    const plot = {
      version: 1, type: 'plot', title: '斜抛运动轨迹',
      view: { xMin: -1, xMax: 46, yMin: -1, yMax: 22, equalAspect: true },
      params: [{ id: 'theta', label: '抛射角 θ', min: 15, max: 75, step: 1, value: 45, unit: '°' }],
      elements: [
        { id: 'traj', kind: 'curve', expr: { x: '(400/9.8)*sind(2*theta)*t', y: '(400/9.8)*sind(theta)^2*4*t*(1-t)' }, from: 0, to: 1, color: 'blue', label: '轨迹' },
        { id: 'ground', kind: 'line', from: [-1, 0], to: [45, 0], color: 'gray' },
        { id: 'apex', kind: 'point', at: ['(400/9.8)*sind(2*theta)/2', '(400/9.8)*sind(theta)^2'], color: 'orange' },
        { id: 'apexLabel', kind: 'label', x: '(400/9.8)*sind(2*theta)/2+1.2', y: '(400/9.8)*sind(theta)^2+1.0', text: '最高点' },
        { id: 'rangeArrow', kind: 'arrow', from: [0, -0.8], to: ['(400/9.8)*sind(2*theta)', -0.8], color: 'green' },
        { id: 'rangeLabel', kind: 'label', x: '(400/9.8)*sind(2*theta)/2', y: -1.6, text: '射程' },
        { id: 'v0', kind: 'vector', from: [0, 0], to: ['20*cosd(theta)', '20*sind(theta)'], color: 'red', label: 'v0' },
        { id: 'vx', kind: 'vector', from: [0, 0], to: ['20*cosd(theta)', 0], color: 'orange', dashed: true },
        { id: 'vy', kind: 'vector', from: [0, 0], to: [0, '20*sind(theta)'], color: 'orange', dashed: true }
      ],
      steps: [
        { label: '初速度分解', show: ['v0', 'vx', 'vy'], hide: ['traj', 'apex', 'apexLabel', 'rangeArrow', 'rangeLabel'] },
        { label: '轨迹为抛物线', show: ['traj'] },
        { label: '最高点', show: ['apex', 'apexLabel'] },
        { label: '射程', show: ['rangeArrow', 'rangeLabel'] }
      ]
    };
    render(`正文\n\`\`\`lo-diagram\n${JSON.stringify(plot)}\n\`\`\``);
    await wait(() => expect(document.querySelector('.diagram-block')).not.toBeNull());
    expect(document.querySelector('.diagram-params')).not.toBeNull();
    expect(document.querySelector('.diagram-steps')).not.toBeNull();
    expect(document.body.textContent).toContain('全图 · 共 4 步');
    const initialSvg = document.querySelector('.diagram-svg')!;
    expect(initialSvg.innerHTML).toContain('轨迹');
    expect(initialSvg.innerHTML).toContain('最高点');
    expect(initialSvg.innerHTML).toContain('射程');
    expect(initialSvg.querySelectorAll('path').length).toBeGreaterThan(0);
    const next = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-btn')).find((b) => b.textContent?.trim() === '下一步')!;
    next.click();
    flushSync();
    expect(document.body.textContent).toContain('第 1/4 步');
    expect(document.body.textContent).toContain('初速度分解');
    expect(document.querySelector('.diagram-svg')!.innerHTML).not.toContain('轨迹');
    const nextAgain = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-btn')).find((b) => b.textContent?.trim() === '下一步')!;
    nextAgain.click();
    flushSync();
    expect(document.body.textContent).toContain('第 2/4 步');
    const svg = document.querySelector('.diagram-svg')!;
    expect(svg.innerHTML).toContain('轨迹');
    expect(svg.innerHTML).not.toContain('NaN');
  });

  it('animates a continuous motion parameter from the play control', async () => {
    const frames: FrameRequestCallback[] = [];
    const originalRaf = globalThis.requestAnimationFrame;
    const originalCancel = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = (() => {}) as typeof cancelAnimationFrame;
    try {
      const plot = {
        version: 1, type: 'plot', title: '圆周运动动态演示',
        view: { xMin: -2, xMax: 2, yMin: -2, yMax: 2, equalAspect: true },
        params: [{ id: 'theta', label: '角度 θ', min: 0, max: 180, step: 1, value: 0 }],
        elements: [
          { id: 'particle', kind: 'point', x: 'cosd(theta)', y: 'sind(theta)', label: '粒子' },
          { id: 'trail', kind: 'arc', cx: 0, cy: 0, r: 1, startAngle: 0, endAngle: 'theta', color: 'blue' }
        ],
        animation: { param: 'theta', from: 0, to: 180, duration: 1000, loop: false, autoplay: false }
      };
      render(`正文\n\`\`\`lo-diagram\n${JSON.stringify(plot)}\n\`\`\``);
      await wait(() => expect(document.querySelector('.diagram-block')).not.toBeNull());
      expect(document.querySelector('.diagram-anim')).not.toBeNull();
      expect(document.body.textContent).toContain('动态演示 · 角度 θ');
      const valueText = () => document.querySelector('.diagram-param-value')!.textContent?.trim();
      expect(valueText()).toBe('0');
      const play = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-btn')).find((b) => b.textContent?.trim() === '播放动态')!;
      play.click();
      flushSync();
      await wait(() => expect(frames.length).toBeGreaterThan(0));
      frames.shift()!(0);
      const next = frames.shift()!;
      next(500);
      flushSync();
      expect(valueText()).toBe('90');
      const last = frames.shift()!;
      last(1000);
      flushSync();
      expect(valueText()).toBe('180');
      expect(document.body.textContent).toContain('播放动态');
    } finally {
      globalThis.requestAnimationFrame = originalRaf;
      globalThis.cancelAnimationFrame = originalCancel;
    }
  });

  it('renders full 2D and 3D primitive matrices through the chat component without falling back', async () => {
    const plot = {
      version: 1, type: 'plot', title: '组件二维矩阵',
      view: { xMin: -4, xMax: 4, yMin: -3, yMax: 3 },
      params: [{ id: 'k', label: 'k', min: 0.5, max: 2, step: 0.1, value: 1 }],
      elements: [
        { kind: 'point', x: 1, y: 1, label: 'P', hollow: true },
        { kind: 'line', from: [-3, 2], to: [3, 2], dashed: true, arrow: 'both' },
        { kind: 'arrow', from: [-3, -2], to: [-1, -2], label: '右' },
        { kind: 'curve', expr: 'y = sin(k*x)', from: -3.14, to: 3.14, color: 'blue' },
        { kind: 'curve', expr: { x: '1.5*cos(t)', y: '1.5*sin(t)' }, from: 0, to: '2*pi', color: 'orange' },
        { kind: 'region', between: { top: 'k*x^2/4', bottom: '-1' }, fill: 'green', opacity: 0.2 },
        { kind: 'region', betweenY: { left: '-2', right: '2' }, fill: 'blue', opacity: 0.15 },
        { kind: 'region', points: [[-1, 0], [0, 1], [1, 0]], fill: 'orange' },
        { kind: 'sector', cx: -2, cy: 1, r: 1, innerR: 0.4, startAngle: -45, endAngle: 45, fill: 'purple' },
        { kind: 'arc', cx: 0, cy: 0, r: 1.5, startAngle: 0, endAngle: 180, color: 'blue' },
        { kind: 'label', x: 0, y: 2.5, text: 'k={k}', align: 'middle' },
        { kind: 'seq', items: ['2', '4', '6'], x: -1, y: -2.5, cellWidth: 0.5, cellHeight: 0.4 },
        { kind: 'vector', from: [0, 0], to: [2, 1], showComponents: true, label: 'v+' },
        { kind: 'vector', from: [0, 0], to: [-2, -1], color: 'orange', label: 'v-' },
        { kind: 'vectorField', exprX: '-y', exprY: 'x', xFrom: -2, xTo: 2, yFrom: -2, yTo: 2, cols: 5, rows: 5, scale: 0.6, normalize: true },
        { kind: 'bar', x: 2.8, y: -1, width: 0.3, height: -0.8, color: 'orange' },
        { kind: 'matrix', rows: [[1, 'a'], [2, 'b']], x: -3, y: -2, cellWidth: 0.4, cellHeight: 0.3 },
        { kind: 'trace', expr: 'k*x^2/4', at: 1, tangent: true, from: -2, to: 2, color: 'red' }
      ],
      steps: [{ label: '第一步' }, { label: '第二步', params: { k: 2 }, hideLabels: true }]
    };
    render(`二维矩阵\n\n\`\`\`lo-diagram\n${JSON.stringify(plot)}\n\`\`\``);
    await wait(() => expect(document.querySelector('.diagram-block')).not.toBeNull());
    expect(document.querySelector('.md-diagram-fallback')).toBeNull();
    expect(document.querySelector('.diagram-svg')).not.toBeNull();
    expect(document.body.textContent).toContain('组件二维矩阵');
    expect(document.body.textContent).toContain('v+');

    const scene = JSON.stringify({
      version: 1, title: '组件三维矩阵', density: 'detailed',
      params: [{ id: 'a', label: 'a', min: 0, max: 2, value: 1 }],
      views: [{ label: '默认', yaw: -40, pitch: 25 }, { label: '俯视', yaw: 0, pitch: 85 }, { label: '正面', yaw: 0, pitch: 0 }],
      elements: [
        { kind: 'point', at: [1, 0, 0], label: 'P' },
        { kind: 'line', from: [-2, 0, 0], to: [2, 0, 0], dashed: true, arrow: 'both' },
        { kind: 'vector', from: [0, 0, 0], to: [1, 1, 1], showComponents: true, color: 'purple' },
        { kind: 'curve', expr: { x: 'cos(t)', y: 'sin(t)', z: 't/3' }, from: 0, to: '2*pi', arrow: true, color: 'orange' },
        { kind: 'vectorField', expr: { x: '-y', y: 'x', z: '0' }, xFrom: -2, xTo: 2, yFrom: -2, yTo: 2, zFrom: -1, zTo: 1, nx: 4, ny: 4, nz: 2, scale: 0.5, color: 'blue' },
        { kind: 'surface', expr: 'a*(x^2+y^2)/4 - 1', xFrom: -2, xTo: 2, yFrom: -2, yTo: 2, resolution: 8, shape: 'disk', mode: 'both', color: 'green' },
        { kind: 'plane', z: 1, xFrom: -2, xTo: 2, yFrom: -2, yTo: 2, shape: 'disk', color: 'gray' },
        { kind: 'sphere', center: [0, 0, 0], r: 1.5, segments: 12, mode: 'both', color: 'blue' },
        { kind: 'cylinder', cx: 2, cy: 1, z0: 0, z1: 1.5, r: 0.4, segments: 10, color: 'purple' },
        { kind: 'cone', cx: -2, cy: 1, baseZ: 0, apexZ: 1.5, r: 0.5, segments: 10, color: 'orange' },
        { kind: 'box', corner: [-1, -1, 0], width: 0.5, depth: 0.5, height: 0.5, color: 'blue' },
        { kind: 'face', points: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], color: 'green', opacity: 0.3 },
        { kind: 'label', at: [0, 0, 2.2], text: 'z轴' }
      ],
      steps: [{ label: '全显' }, { label: '隐藏向量场', hide: ['vf'] }]
    });
    render(`三维矩阵\n\n\`\`\`lo-scene3d\n${scene}\n\`\`\``);
    await wait(() => expect(document.querySelector('.scene-block')).not.toBeNull());
    expect(document.querySelector('.md-diagram-fallback')).toBeNull();
    expect(document.body.textContent).toContain('组件三维矩阵');
    expect(document.body.textContent).toContain('俯视');
    const image = await waitForElement<HTMLImageElement>('.scene-fallback');
    expect(image.src.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    const svg = decodeURIComponent(image.src);
    expect(svg).toContain('<svg');
    expect(svg).not.toContain('NaN');
    expect(svg).not.toContain('undefined');
  });

  it('downloads the current 2D and 3D figure state as a local SVG', async () => {
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    const blobs: Blob[] = [];
    const create = vi.fn((blob: Blob | MediaSource) => {
      blobs.push(blob as Blob);
      return 'blob:figure';
    });
    URL.createObjectURL = create as typeof URL.createObjectURL;
    URL.revokeObjectURL = vi.fn() as typeof URL.revokeObjectURL;
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      render(`正文\n\`\`\`lo-diagram\n${DIAGRAM_FORMAT_EXAMPLE}\n\`\`\``);
      await wait(() => expect(document.querySelector('.diagram-block')).not.toBeNull());
      const button2d = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-btn')).find((b) => b.textContent?.trim() === '下载 SVG');
      expect(button2d).toBeTruthy();
      button2d!.click();
      flushSync();
      expect(blobs).toHaveLength(1);
      expect(blobs[0].type).toContain('image/svg+xml');

      render(`正文\n\`\`\`lo-scene3d\n${SCENE3D_FORMAT_EXAMPLE}\n\`\`\``);
      await wait(() => expect(document.querySelector('.scene-block')).not.toBeNull());
      const button3d = Array.from(document.querySelectorAll<HTMLButtonElement>('.scene-btn')).find((b) => b.textContent?.trim() === '下载 SVG');
      expect(button3d).toBeTruthy();
      button3d!.click();
      flushSync();
      expect(blobs).toHaveLength(2);
      expect(click).toHaveBeenCalledTimes(2);
    } finally {
      click.mockRestore();
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });

  it('interpolates a 2-3 step 2D demo across continuous animation frames', async () => {
    const frames: FrameRequestCallback[] = [];
    const originalRaf = globalThis.requestAnimationFrame;
    const originalCancel = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = (() => {}) as typeof cancelAnimationFrame;
    try {
      const plot = {
        version: 1, type: 'plot', title: '驻波动画',
        view: { xMin: -0.3, xMax: 4.3, yMin: -1.6, yMax: 1.6 },
        params: [{ id: 'n', label: '谐波 n', min: 1, max: 3, step: 1, value: 1 }],
        elements: [
          { id: 'wave', kind: 'curve', expr: 'sin((2*n-1)*pi*x/8)', from: 0, to: 4, color: 'blue' },
          { id: 'antinode', kind: 'point', x: 4, y: 'sin((2*n-1)*pi/2)', label: '波腹', color: 'red' }
        ],
        steps: [
          { label: 'n=1：基波', params: { n: 1 } },
          { label: 'n=2：多一个波节', params: { n: 2 } },
          { label: 'n=3：波节波腹更多', params: { n: 3 } }
        ]
      };
      render(`驻波\n\n\`\`\`lo-diagram\n${JSON.stringify(plot)}\n\`\`\``);
      await wait(() => expect(document.querySelector('.diagram-block')).not.toBeNull());
      const value = () => Number(document.querySelector('.diagram-param-value')!.textContent?.trim());
      const svg = document.querySelector('.diagram-svg')!;
      const curveBefore = svg.querySelector('path');
      expect(curveBefore).not.toBeNull();
      expect(value()).toBe(1);
      const play = Array.from(document.querySelectorAll<HTMLButtonElement>('.diagram-btn')).find((b) => b.textContent?.trim() === '播放')!;
      play.click();
      flushSync();
      await wait(() => expect(frames.length).toBeGreaterThan(0));
      frames.shift()!(0);
      frames.shift()!(800);
      flushSync();
      expect(document.body.textContent).toContain('第 2/3 步');
      frames.shift()!(1600);
      flushSync();
      expect(value()).toBeCloseTo(1.5, 3);
      expect(svg.querySelector('path')).toBe(curveBefore);
      expect(svg.querySelectorAll('path')).toHaveLength(1);
      frames.shift()!(2400);
      flushSync();
      expect(value()).toBe(2);
      frames.shift()!(2900);
      frames.shift()!(3700);
      flushSync();
      expect(value()).toBeCloseTo(2.5, 3);
      expect(document.body.textContent).toContain('第 3/3 步');
      frames.shift()!(4500);
      flushSync();
      expect(value()).toBe(3);
      expect(frames.length).toBe(0);
      expect(play.textContent?.trim()).toBe('播放');
    } finally {
      globalThis.requestAnimationFrame = originalRaf;
      globalThis.cancelAnimationFrame = originalCancel;
    }
  });

  it('interpolates 3D step parameters and camera across continuous animation frames', async () => {
    const frames: FrameRequestCallback[] = [];
    const originalRaf = globalThis.requestAnimationFrame;
    const originalCancel = globalThis.cancelAnimationFrame;
    globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      frames.push(callback);
      return frames.length;
    }) as typeof requestAnimationFrame;
    globalThis.cancelAnimationFrame = (() => {}) as typeof cancelAnimationFrame;
    try {
      const scene = {
        version: 1, title: '三维步骤动画',
        camera: { yaw: -40, pitch: 20, zoom: 1 },
        params: [{ id: 'a', label: '参数 a', min: 0, max: 2, step: 0.1, value: 0 }],
        elements: [{ kind: 'point', at: ['a', 0, 0], label: 'P' }],
        steps: [
          { label: '起点', params: { a: 0 }, camera: { yaw: -40, pitch: 20, zoom: 1 } },
          { label: '转到侧视并放大', params: { a: 2 }, camera: { yaw: 40, pitch: 20, zoom: 2 } }
        ]
      };
      render(`三维动画\n\n\`\`\`lo-scene3d\n${JSON.stringify(scene)}\n\`\`\``);
      await wait(() => expect(document.querySelector('.scene-block')).not.toBeNull());
      const value = () => Number(document.querySelector('.scene-param-value')!.textContent?.trim());
      const zoom = () => document.querySelector('.scene-zoom-value')!.textContent?.trim();
      expect(value()).toBe(0);
      expect(zoom()).toBe('100%');
      const play = Array.from(document.querySelectorAll<HTMLButtonElement>('.scene-btn')).find((b) => b.textContent?.trim() === '播放')!;
      play.click();
      flushSync();
      await wait(() => expect(frames.length).toBeGreaterThan(0));
      frames.shift()!(0);
      frames.shift()!(800);
      flushSync();
      expect(document.body.textContent).toContain('第 2/2 步');
      frames.shift()!(1600);
      flushSync();
      expect(value()).toBeCloseTo(1, 3);
      expect(zoom()).toBe('150%');
      frames.shift()!(2400);
      flushSync();
      expect(value()).toBe(2);
      expect(zoom()).toBe('200%');
      expect(frames.length).toBe(0);
      expect(play.textContent?.trim()).toBe('播放');
    } finally {
      globalThis.requestAnimationFrame = originalRaf;
      globalThis.cancelAnimationFrame = originalCancel;
    }
  });
});
