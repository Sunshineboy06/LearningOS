/**
 * Interactive knowledge-visual sandbox engine (`lo-visual`).
 *
 * Delivers ChatGPT / Claude-caliber interactive educational visuals inside a strictly
 * offline, opaque-origin iframe (`sandbox="allow-scripts"`, `CSP: default-src 'none'`):
 *  - Editorial dashboard CSS (KPI metric grid, auto-filled gradient sliders, segmented pills,
 *    subtle staged canvas/SVG surfaces, live light/dark synchronization);
 *  - Built-in zero-dependency `LO.plot(canvas, opts)` scientific plotting engine with true
 *    equal-aspect physics coordinates, nice ticks, subtle gridlines, glow curves, area gradients,
 *    vectors, angle arcs, drop-line callout points, and animated balls;
 *  - Accurate scrollHeight + ResizeObserver height sync (no clipped bottom bars) and 2x PNG export.
 */

export const VISUAL_FENCE = 'lo-visual';
export const VISUAL_MAX_CHARS = 42_000;

export type VisualThemeMode = 'light' | 'dark';

export interface VisualSpec {
  title?: string;
  caption?: string;
  bodyHtml: string;
  styles: string;
  scripts: string;
  raw: string;
  hasSvg: boolean;
  hasCanvas: boolean;
  interactive: boolean;
}

export type VisualParseResult =
  | { ok: true; spec: VisualSpec; warnings?: string[] }
  | { ok: false; error: string };

/**
 * Concise, high-signal prompt guide for `lo-visual` (kept compact; replaces legacy JSON guide).
 */
export const VISUAL_PROMPT_GUIDE = `【交互知识图解】需画图或交互演示时，直接在回复输出 \`\`\`${VISUAL_FENCE}（无需查外部绘图工具；3D 旋转用 \`\`\`lo-scene3d，旧历史兼容 \`\`\`lo-diagram）；每图聚焦一个核心关系并放讲解附近（图文邻近）。
写纯净 HTML 片段（免 html/body 外壳，支持内联 \`<script>\` 沙盒交互），首行加 \`<!-- title: 标题 -->\`：
- **布局**：顶部 \`.controls\` 放 \`.seg\` 切换（选中加 \`.active\`）或 \`.control\` 滑块（\`label\`+\`input[type="range"]\`+\`output\`），底部 \`.stats\` 放 \`.stat\` 指标卡（\`<span>标签</span><strong>数值</strong>\`）；
- **器件/电路/结构原理图**（如 PN 结、螺线管、光路、生物结构）：**必须用原生 \`<svg viewBox="0 0 W H">\` 把细节画饱满**（空穴/电子、带圈离子、箭头、虚线、圆角分区，无坐标轴，核对正负号），切勿退化成粗糙 Canvas \`fillRect\`；交互只需 JS 改 SVG 元素属性/显隐与 \`.stat\` 数值（配合 CSS \`transition\`）；
- **坐标系/抛体/波动/函数/向量**：用 \`<canvas>\` + \`const p = LO.plot(canvas, {xMin,xMax,yMin,yMax,equalAspect:true,xLabel,yLabel})\`（\`p.curve\`/\`p.vector\`/\`p.point\`/\`p.angle\`/\`p.ball\`），加 \`LO.onTheme(draw)\`。
内置变量 \`--ink\`/\`--surface\`/\`--rule\`/\`--accent\`/\`--blue\`/\`--green\`/\`--amber\`/\`--red\`/\`--purple\` 及浅底 \`--*-soft\`。严禁外链/CDN，标注不重叠。`;

const FORBIDDEN_TAG_RE = /<\s*(iframe|object|embed|applet|base|frame|frameset|portal)\b/i;
const FORBIDDEN_REFRESH_RE = /<\s*meta\b[^>]*http-equiv\s*=\s*["']?\s*refresh\b/i;
const EXTERNAL_ATTR_RE = /\b(?:src|href|action|formaction|poster|xlink:href)\s*=\s*(?:["']\s*(?:https?:|\/\/|ftp:|file:|javascript:)|(?:https?:|\/\/))/i;
const EXTERNAL_CSS_URL_RE = /url\(\s*["']?\s*(?:https?:|\/\/|ftp:|file:)/i;
const EXTERNAL_IMPORT_RE = /@import\s+(?:url\s*\()?\s*["']?\s*(?:https?:|\/\/)/i;
const NETWORK_API_RE = /\b(?:fetch\s*\(|XMLHttpRequest\b|WebSocket\b|EventSource\b|navigator\.sendBeacon\b|importScripts\b)/;
const DYNAMIC_REMOTE_IMPORT_RE = /\bimport\s*\(\s*["'`]\s*(?:https?:|\/\/)/i;

function stripMarkdownWrapper(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = /^```[ \t]*[A-Za-z][\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(trimmed);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function cleanMeta(text: string | undefined, max = 64): string | undefined {
  if (!text) return undefined;
  const clean = text.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return undefined;
  const chars = Array.from(clean);
  return chars.length <= max ? clean : chars.slice(0, max - 1).join('').trimEnd() + '…';
}

export function parseVisualSpec(raw: string): VisualParseResult {
  const cleaned = stripMarkdownWrapper(String(raw ?? ''));
  if (!cleaned) return { ok: false, error: '交互图解内容为空' };
  if (cleaned.length > VISUAL_MAX_CHARS) {
    return { ok: false, error: `交互图解超出长度上限（${VISUAL_MAX_CHARS} 字符）` };
  }

  if (FORBIDDEN_TAG_RE.test(cleaned)) {
    return { ok: false, error: '交互图解不允许嵌套 iframe/object/embed 等标签' };
  }
  if (FORBIDDEN_REFRESH_RE.test(cleaned)) {
    return { ok: false, error: '交互图解不允许使用 meta refresh 跳转' };
  }
  if (EXTERNAL_ATTR_RE.test(cleaned) || EXTERNAL_CSS_URL_RE.test(cleaned) || EXTERNAL_IMPORT_RE.test(cleaned)) {
    return { ok: false, error: '交互图解必须完全离线，不允许引用外部链接或 CDN 资源' };
  }
  if (NETWORK_API_RE.test(cleaned) || DYNAMIC_REMOTE_IMPORT_RE.test(cleaned)) {
    return { ok: false, error: '交互图解不允许发起网络请求' };
  }

  let working = cleaned;
  let title: string | undefined;
  let caption: string | undefined;

  working = working.replace(/<!--\s*title\s*:\s*([\s\S]*?)-->/i, (_m, value: string) => {
    if (!title) title = cleanMeta(value, 48);
    return '';
  });
  working = working.replace(/<!--\s*caption\s*:\s*([\s\S]*?)-->/i, (_m, value: string) => {
    if (!caption) caption = cleanMeta(value, 180);
    return '';
  });

  const docTitle = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(working);
  if (docTitle && !title) title = cleanMeta(docTitle[1], 48);

  const styles: string[] = [];
  const scripts: string[] = [];

  working = working.replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_m, css: string) => {
    if (css.trim()) styles.push(css.trim());
    return '';
  });
  working = working.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (_m, attrs: string, js: string) => {
    if (/\bsrc\s*=/i.test(attrs)) return '';
    if (js.trim()) scripts.push(js.trim());
    return '';
  });

  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(working);
  if (bodyMatch) {
    working = bodyMatch[1];
  } else {
    working = working
      .replace(/<!doctype[^>]*>/gi, '')
      .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, '')
      .replace(/<\/?(?:html|body)\b[^>]*>/gi, '');
  }

  const bodyHtml = working.trim();
  const hasSvg = /<svg\b/i.test(bodyHtml);
  const hasCanvas = /<canvas\b/i.test(bodyHtml);
  const hasElement = /<[a-z][\w-]*[\s>]/i.test(bodyHtml);
  if (!hasElement) {
    return { ok: false, error: '交互图解缺少可视 HTML / SVG / Canvas 元素' };
  }

  if (!title) {
    const headingMatch = /<(?:h1|h2|h3)\b[^>]*>([\s\S]*?)<\/(?:h1|h2|h3)>/i.exec(bodyHtml);
    if (headingMatch) title = cleanMeta(headingMatch[1], 48);
  }
  if (!title && hasSvg) {
    const svgTitle = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(bodyHtml);
    if (svgTitle) title = cleanMeta(svgTitle[1], 48);
  }

  const interactive =
    scripts.length > 0 ||
    /<(?:button|input|select|details|summary)\b/i.test(bodyHtml) ||
    /\bon[a-z]+\s*=/i.test(bodyHtml);

  const warnings: string[] = [];
  if (!hasSvg && !hasCanvas) {
    warnings.push('未包含 <svg> 或 <canvas>，将以纯 HTML 交互组件渲染');
  }

  return {
    ok: true,
    spec: {
      ...(title ? { title } : {}),
      ...(caption ? { caption } : {}),
      bodyHtml,
      styles: styles.join('\n\n'),
      scripts: scripts.join('\n;\n'),
      raw: cleaned,
      hasSvg,
      hasCanvas,
      interactive
    },
    ...(warnings.length > 0 ? { warnings } : {})
  };
}

function safeInlineStyle(css: string): string {
  return css.replace(/<\/style/gi, '<\\/style');
}

function safeInlineScript(js: string): string {
  return js.replace(/<\/script/gi, '<\\/script');
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Extracts a safe static HTML figure from a `lo-visual` block for print / standalone HTML export.
 * If the visual contains a static `<svg>`, keeps the sanitized vector figure; otherwise renders a clean callout.
 */
export function renderVisualStaticHtml(raw: string): string {
  const parsed = parseVisualSpec(raw);
  if (!parsed.ok) {
    return `<div class="lo-figure-error" role="note">交互图解无效：${escapeHtml(parsed.error)}</div>`;
  }
  const { spec } = parsed;
  const svgMatch = /<svg\b[\s\S]*?<\/svg>/i.exec(spec.bodyHtml);
  const titleHtml = spec.title ? `<div class="lo-figure-title">${escapeHtml(spec.title)}</div>` : '';
  const captionHtml = spec.caption ? `<figcaption class="lo-figure-caption">${escapeHtml(spec.caption)}</figcaption>` : '';
  if (svgMatch) {
    const cleanSvg = svgMatch[0]
      .replace(/<script\b[\s\S]*?<\/script>/gi, '')
      .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    return `<figure class="lo-figure lo-figure-diagram">${titleHtml}<div class="lo-figure-panel">${cleanSvg}</div>${captionHtml}</figure>`;
  }
  return `<figure class="lo-figure lo-figure-diagram">${titleHtml}<div class="lo-figure-panel"><p style="margin:0;color:#475569;font-size:13px">此交互动画图解（${escapeHtml(spec.title || '动态演示')}）需在 Learning OS 内实时交互查看。</p></div>${captionHtml}</figure>`;
}

export interface BuildVisualSandboxOptions {
  instanceId: string;
  theme?: VisualThemeMode;
  compact?: boolean;
}

const DESIGN_SYSTEM_CSS = `
:root, [data-theme="light"] {
  color-scheme: light;
  --bg: #ffffff;
  --surface: #ffffff;
  --surface-2: #f4f7fb;
  --stage-bg: #f8fafd;
  --card: #f8fafd;
  --border: #dce5f0;
  --rule: #dce5f0;
  --track: #dbe4f0;
  --grid-line: rgba(100, 116, 139, 0.14);
  --axis-line: #8fa0b5;
  --ink: #16202e;
  --ink-2: #475569;
  --ink-3: #64748b;
  --muted: #64748b;

  --accent: #2563eb;
  --accent-strong: #1d4ed8;
  --accent-soft: #e7f0ff;
  --blue: #2563eb;
  --blue-soft: #e7f0ff;
  --green: #16805c;
  --green-soft: #e4f5ee;
  --teal: #0f766e;
  --teal-soft: #e1f4f2;
  --amber: #d97706;
  --orange: #d97706;
  --amber-soft: #fef3dc;
  --orange-soft: #fef3dc;
  --red: #dc2626;
  --red-soft: #fee9e8;
  --purple: #6d28d9;
  --purple-soft: #efe9fe;
  --gray: #64748b;
  --gray-soft: #eef2f6;
  --copper: #b45309;
  --copper-soft: #f5e6d3;

  --radius: 12px;
  --radius-sm: 8px;
  --shadow-xs: 0 1px 2px rgba(15, 23, 42, 0.04);
  --shadow-sm: 0 2px 8px rgba(15, 23, 42, 0.05);
  --font-sans: "Instrument Sans", "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
  --font-serif: "Literata", Georgia, "Songti SC", serif;
  --font-mono: ui-monospace, "Cascadia Code", "SFMono-Regular", Consolas, monospace;
}

[data-theme="dark"] {
  color-scheme: dark;
  --bg: #131924;
  --surface: #131924;
  --surface-2: #1b2332;
  --stage-bg: #161e2c;
  --card: #192231;
  --border: #2a364a;
  --rule: #2a364a;
  --track: #2b384d;
  --grid-line: rgba(148, 163, 184, 0.12);
  --axis-line: #6b7d96;
  --ink: #ecf2fa;
  --ink-2: #b4c1d4;
  --ink-3: #8393aa;
  --muted: #8393aa;

  --accent: #60a5fa;
  --accent-strong: #93c5fd;
  --accent-soft: #1b2e4b;
  --blue: #60a5fa;
  --blue-soft: #1b2e4b;
  --green: #34d399;
  --green-soft: #14332a;
  --teal: #2dd4bf;
  --teal-soft: #133434;
  --amber: #fbbf24;
  --orange: #fbbf24;
  --amber-soft: #382a14;
  --orange-soft: #382a14;
  --red: #f87171;
  --red-soft: #3a1d22;
  --purple: #a78bfa;
  --purple-soft: #2a2145;
  --gray: #94a3b8;
  --gray-soft: #232d3f;
  --copper: #f59e0b;
  --copper-soft: #3a2a18;

  --shadow-xs: 0 1px 2px rgba(0, 0, 0, 0.25);
  --shadow-sm: 0 2px 10px rgba(0, 0, 0, 0.3);
}

*, *::before, *::after { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  background: var(--surface);
  color: var(--ink);
  font-family: var(--font-sans);
  font-size: 13.5px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
  overflow-x: hidden;
  overflow-y: hidden;
}

#lo-root {
  padding: 16px 18px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
body.is-compact #lo-root { padding: 12px 14px 14px; gap: 11px; }

h1, h2, h3, h4 {
  margin: 0;
  color: var(--ink);
  font-weight: 600;
  line-height: 1.3;
}
h1 { font-size: 15px; }
h2 { font-size: 14px; }
h3 { font-size: 13px; }
p { margin: 0; color: var(--ink-2); }

svg {
  display: block;
  width: 100%;
  max-width: 100%;
  height: auto;
  overflow: visible;
  user-select: none;
}
canvas {
  display: block;
  width: 100%;
  max-width: 100%;
  border-radius: 9px;
}

/* Clean borderless editorial staging — avoids heavy nested card-in-card boxes */
.stage, .canvas-wrap, .viz-stage {
  background: transparent;
  border: 0;
  border-radius: var(--radius);
  padding: 4px 0;
  overflow: visible;
}
#lo-root > canvas, .stage > canvas {
  background: var(--stage-bg);
  border: 1px solid color-mix(in srgb, var(--border) 65%, transparent);
  border-radius: 10px;
}
#lo-root > svg, .stage > svg {
  background: transparent;
  padding: 2px 0;
}

/* Light, uncluttered control bar */
.controls, .bar, .toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 18px;
  padding: 9px 12px;
  background: var(--surface-2);
  border: 0;
  border-radius: 10px;
}

.control, .field {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex: 1 1 210px;
  min-width: 185px;
  font-size: 12.5px;
  color: var(--ink-2);
}
.control label, .field label {
  font-weight: 600;
  color: var(--ink-2);
  white-space: nowrap;
  flex: none;
}
.control input[type="range"], .field input[type="range"] {
  flex: 1 1 90px;
  min-width: 84px;
}
.control output, .field output, .val {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink);
  background: var(--surface);
  border: 1px solid var(--border);
  padding: 2px 8px;
  border-radius: 999px;
  min-width: 48px;
  text-align: center;
  flex: none;
}

/* Segmented switches */
.seg, .tabs, .btn-group {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 3px;
  padding: 3px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  box-shadow: var(--shadow-xs);
}

button {
  appearance: none;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink-2);
  font: inherit;
  font-size: 12.5px;
  font-weight: 550;
  line-height: 1.25;
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, box-shadow 140ms ease, transform 90ms ease;
}
button:hover {
  color: var(--ink);
  border-color: var(--accent);
}
button:active {
  transform: translateY(0.5px);
}
button.active, button.on, button.is-active, button.selected,
button[aria-pressed="true"], button[aria-selected="true"], button[data-active="true"], button.primary {
  background: var(--accent);
  border-color: var(--accent);
  color: #ffffff;
  box-shadow: 0 1px 4px rgba(37, 99, 235, 0.28);
}
.seg button, .tabs button {
  border-color: transparent;
  background: transparent;
  padding: 5px 11px;
  border-radius: 7px;
}
.seg button:hover, .tabs button:hover {
  background: var(--surface-2);
  border-color: transparent;
}
.seg button.active, .seg button.on, .seg button.is-active, .seg button.selected,
.seg button[aria-pressed="true"], .seg button[aria-selected="true"], .seg button[data-active="true"],
.tabs button.active, .tabs button.on, .tabs button.is-active, .tabs button.selected,
.tabs button[aria-pressed="true"], .tabs button[aria-selected="true"], .tabs button[data-active="true"] {
  background: var(--accent);
  color: #ffffff;
}

/* Modern range slider with dynamic filled track */
input[type="range"] {
  -webkit-appearance: none;
  appearance: none;
  width: 140px;
  height: 6px;
  border-radius: 999px;
  background: var(--track);
  outline: none;
  cursor: pointer;
}
input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--surface);
  border: 2.5px solid var(--accent);
  box-shadow: 0 1px 4px rgba(15, 23, 42, 0.22);
  transition: transform 120ms ease, box-shadow 120ms ease;
}
input[type="range"]::-webkit-slider-thumb:hover {
  transform: scale(1.14);
  box-shadow: 0 2px 8px rgba(37, 99, 235, 0.34);
}

/* Clean border-light KPI metric strip */
.stats, .metrics, .readout {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(126px, 1fr));
  gap: 8px;
  width: 100%;
}
.controls .stats, .controls .metrics {
  display: flex;
  flex-wrap: wrap;
  width: auto;
  gap: 8px;
}
.stat, .metric {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 12px;
  border-radius: 9px;
  background: var(--surface-2);
  border: 0;
  font-size: 11.5px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}
.stat strong, .metric strong {
  color: var(--ink);
  font-family: var(--font-mono);
  font-size: 14.5px;
  font-weight: 700;
  line-height: 1.25;
}
.controls .stat, .controls .metric, .pill {
  flex-direction: row;
  align-items: baseline;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 999px;
  border-left-width: 1px;
  background: var(--surface);
  font-size: 12px;
}
.controls .stat strong, .controls .metric strong, .pill strong {
  font-size: 12.5px;
  font-weight: 650;
}

.legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 18px;
  font-size: 12px;
  color: var(--ink-2);
}
.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  display: inline-block;
  flex: none;
}

.caption, .note {
  font-size: 12.5px;
  color: var(--ink-2);
  line-height: 1.55;
  padding: 9px 13px;
  background: var(--surface-2);
  border-left: 3px solid var(--accent);
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
}

#lo-runtime-error {
  display: none;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--red-soft);
  border: 1px solid var(--red);
  color: var(--red);
  font-size: 12.5px;
  font-family: var(--font-mono);
  white-space: pre-wrap;
}
`;

const RUNTIME_BRIDGE_JS = `
  var themeListeners = [];
  var lastHeight = 0;

  function post(payload) {
    try { window.parent.postMessage(Object.assign({ id: INSTANCE_ID }, payload), '*'); } catch (_) {}
  }

  function paintRange(el) {
    if (!el || el.type !== 'range') return;
    var min = parseFloat(el.min); if (!isFinite(min)) min = 0;
    var max = parseFloat(el.max); if (!isFinite(max)) max = 100;
    var val = parseFloat(el.value); if (!isFinite(val)) val = min;
    var pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
    el.style.background = 'linear-gradient(to right, var(--accent) 0%, var(--accent) ' + pct + '%, var(--track) ' + pct + '%, var(--track) 100%)';
  }

  function paintAllRanges() {
    var ranges = document.querySelectorAll('input[type="range"]');
    for (var i = 0; i < ranges.length; i++) paintRange(ranges[i]);
  }

  function measureHeight() {
    var root = document.getElementById('lo-root');
    var err = document.getElementById('lo-runtime-error');
    var rectH = root ? Math.ceil(root.getBoundingClientRect().height) : 0;
    var scrollH = root ? Math.ceil(root.scrollHeight) : 0;
    var bodyH = document.body ? Math.ceil(document.body.scrollHeight) : 0;
    var h = Math.max(rectH, scrollH, bodyH);
    if (err && err.style.display === 'block') h += Math.ceil(err.getBoundingClientRect().height) + 12;
    h = Math.max(140, Math.min(2400, h + 8));
    if (Math.abs(h - lastHeight) >= 2) {
      lastHeight = h;
      post({ type: 'lo-visual:resize', height: h });
    }
  }

  window.__loReportError = function(err) {
    var msg = err && err.message ? err.message : String(err || '脚本执行异常');
    var box = document.getElementById('lo-runtime-error');
    if (box) {
      box.textContent = '交互脚本出错：' + msg;
      box.style.display = 'block';
    }
    post({ type: 'lo-visual:error', message: msg });
    measureHeight();
  };

  window.addEventListener('error', function(e) {
    window.__loReportError(e.error || e.message);
  });
  window.addEventListener('unhandledrejection', function(e) {
    window.__loReportError(e.reason || '未处理的异步异常');
  });

  function resolveColor(name) {
    if (!name) return resolveColor('accent');
    var key = String(name).trim();
    if (/^(?:#|rgb|hsl|rgba|hsla)/i.test(key)) return key;
    if (!key.startsWith('--')) key = '--' + key;
    var val = getComputedStyle(document.documentElement).getPropertyValue(key).trim();
    return val || key;
  }

  function hiDpi(canvas, width, height) {
    var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    var w = Math.max(100, Math.round(width || canvas.clientWidth || 640));
    var h = Math.max(80, Math.round(height || 340));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = '100%';
    canvas.style.height = 'auto';
    canvas.style.aspectRatio = w + ' / ' + h;
    var ctx = canvas.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  function niceStep(span, targetTicks) {
    var raw = Math.abs(span) / Math.max(2, targetTicks || 6);
    if (!isFinite(raw) || raw <= 0) return 1;
    var pow = Math.pow(10, Math.floor(Math.log10(raw)));
    var frac = raw / pow;
    var mult = frac <= 1.5 ? 1 : frac <= 3.2 ? 2 : frac <= 7 ? 5 : 10;
    return mult * pow;
  }

  function fmtTick(v) {
    if (Math.abs(v) < 1e-9) return '0';
    var a = Math.abs(v);
    if (a >= 1000 || a < 0.01) return v.toPrecision(2);
    return String(Math.round(v * 1000) / 1000);
  }

  /**
   * Built-in editorial scientific plotting helper (LO.plot).
   * Guarantees crisp hi-DPI rendering, optional 1:1 equal-aspect physics coordinates,
   * clean auto ticks, subtle gridlines, glow curves, vectors, angle arcs, and callout points.
   */
  function createPlot(canvas, opts) {
    opts = opts || {};
    var W = Math.round(opts.w || opts.width || 660);
    var H = Math.round(opts.h || opts.height || 340);
    var ctx = hiDpi(canvas, W, H);
    var pad = { l: opts.padLeft || 54, r: opts.padRight || 28, t: opts.padTop || 28, b: opts.padBottom || 44 };
    var availW = W - pad.l - pad.r;
    var availH = H - pad.t - pad.b;

    var xMin = isFinite(opts.xMin) ? opts.xMin : 0;
    var xMax = isFinite(opts.xMax) ? opts.xMax : 10;
    var yMin = isFinite(opts.yMin) ? opts.yMin : 0;
    var yMax = isFinite(opts.yMax) ? opts.yMax : 10;
    if (xMax <= xMin) xMax = xMin + 1;
    if (yMax <= yMin) yMax = yMin + 1;

    var scaleX = availW / (xMax - xMin);
    var scaleY = availH / (yMax - yMin);
    var left = pad.l, top = pad.t, plotW = availW, plotH = availH;

    if (opts.equalAspect) {
      var s = Math.min(scaleX, scaleY);
      scaleX = s; scaleY = s;
      // Expand the unused axis cleanly to fill the canvas while keeping exact 1:1 geometry!
      var extraX = (availW - (xMax - xMin) * s) / s;
      var extraY = (availH - (yMax - yMin) * s) / s;
      if (extraX > 0) xMax += extraX;
      if (extraY > 0) yMax += extraY;
    }

    function sx(x) { return left + (x - xMin) * scaleX; }
    function sy(y) { return top + plotH - (y - yMin) * scaleY; }

    // Background fill
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = resolveColor('stage-bg');
    ctx.fillRect(0, 0, W, H);

    var showGrid = opts.grid !== false;
    var showAxes = opts.axes !== false;
    var showTicks = opts.ticks !== false;
    var stepX = niceStep(xMax - xMin, Math.round(plotW / 85));
    var stepY = niceStep(yMax - yMin, Math.round(plotH / 65));

    // Subtle gridlines
    if (showGrid) {
      ctx.save();
      ctx.strokeStyle = resolveColor('grid-line');
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var gx = Math.ceil(xMin / stepX) * stepX; gx <= xMax + 1e-9; gx += stepX) {
        var px = Math.round(sx(gx)) + 0.5;
        ctx.moveTo(px, top); ctx.lineTo(px, top + plotH);
      }
      for (var gy = Math.ceil(yMin / stepY) * stepY; gy <= yMax + 1e-9; gy += stepY) {
        var py = Math.round(sy(gy)) + 0.5;
        ctx.moveTo(left, py); ctx.lineTo(left + plotW, py);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Crisp axes with solid arrowheads and clean tick labels
    if (showAxes) {
      var axColor = resolveColor('axis-line');
      var inkMuted = resolveColor('ink-3');
      var xAxisY = (yMin <= 0 && yMax >= 0) ? sy(0) : top + plotH;
      var yAxisX = (xMin <= 0 && xMax >= 0) ? sx(0) : left;

      ctx.save();
      ctx.strokeStyle = axColor;
      ctx.fillStyle = axColor;
      ctx.lineWidth = 1.4;
      // X axis
      ctx.beginPath(); ctx.moveTo(left, xAxisY); ctx.lineTo(left + plotW + 10, xAxisY); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(left + plotW + 13, xAxisY);
      ctx.lineTo(left + plotW + 5, xAxisY - 3.8);
      ctx.lineTo(left + plotW + 5, xAxisY + 3.8);
      ctx.closePath(); ctx.fill();
      // Y axis
      ctx.beginPath(); ctx.moveTo(yAxisX, top + plotH); ctx.lineTo(yAxisX, top - 10); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(yAxisX, top - 13);
      ctx.lineTo(yAxisX - 3.8, top - 5);
      ctx.lineTo(yAxisX + 3.8, top - 5);
      ctx.closePath(); ctx.fill();

      if (showTicks) {
        ctx.font = '500 11px ui-monospace, "Cascadia Code", Consolas, monospace';
        ctx.fillStyle = inkMuted;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        for (var tx = Math.ceil(xMin / stepX) * stepX; tx <= xMax + 1e-9; tx += stepX) {
          var tpx = sx(tx);
          if (Math.abs(tpx - yAxisX) < 10 && Math.abs(tx) < 1e-6) continue;
          ctx.beginPath(); ctx.moveTo(tpx, xAxisY - 3); ctx.lineTo(tpx, xAxisY + 3); ctx.stroke();
          ctx.fillText(fmtTick(tx), tpx, xAxisY + 7);
        }
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        for (var ty = Math.ceil(yMin / stepY) * stepY; ty <= yMax + 1e-9; ty += stepY) {
          var tpy = sy(ty);
          if (Math.abs(tpy - xAxisY) < 10 && Math.abs(ty) < 1e-6) continue;
          ctx.beginPath(); ctx.moveTo(yAxisX - 3, tpy); ctx.lineTo(yAxisX + 3, tpy); ctx.stroke();
          ctx.fillText(fmtTick(ty), yAxisX - 8, tpy);
        }
      }

      ctx.font = '600 12px "Instrument Sans", "Microsoft YaHei", sans-serif';
      ctx.fillStyle = resolveColor('ink-2');
      if (opts.xLabel) {
        ctx.textAlign = 'right'; ctx.textBaseline = 'top';
        ctx.fillText(opts.xLabel, left + plotW + 12, xAxisY + 21);
      }
      if (opts.yLabel) {
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillText(opts.yLabel, yAxisX + 9, top - 11);
      }
      ctx.restore();
    }

    function drawTextPill(px, py, text, o) {
      o = o || {};
      ctx.save();
      ctx.font = (o.weight || '600') + ' ' + (o.size || 12) + 'px "Instrument Sans", "Microsoft YaHei", sans-serif';
      var align = o.align || 'left';
      var padX = 5, padY = 2;
      var m = ctx.measureText(text);
      var tw = m.width;
      var th = (o.size || 12) + 4;
      var rx = align === 'center' ? px - tw / 2 - padX : align === 'right' ? px - tw - padX : px - padX;
      var ry = py - th / 2 - padY;
      if (o.bg !== false) {
        ctx.fillStyle = resolveColor('stage-bg');
        ctx.globalAlpha = 0.88;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(rx, ry, tw + padX * 2, th + padY * 2, 5);
        else ctx.rect(rx, ry, tw + padX * 2, th + padY * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = resolveColor(o.color || 'ink');
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillText(text, px, py);
      ctx.restore();
    }

    return {
      ctx: ctx, W: W, H: H, sx: sx, sy: sy, scaleX: scaleX, scaleY: scaleY,
      xMin: xMin, xMax: xMax, yMin: yMin, yMax: yMax,
      line: function(x1, y1, x2, y2, o) {
        o = o || {};
        ctx.save();
        ctx.strokeStyle = resolveColor(o.color || 'gray');
        ctx.lineWidth = o.width || 1.5;
        if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
        if (o.dashed) ctx.setLineDash(Array.isArray(o.dashed) ? o.dashed : [5, 4]);
        ctx.beginPath(); ctx.moveTo(sx(x1), sy(y1)); ctx.lineTo(sx(x2), sy(y2)); ctx.stroke();
        ctx.restore();
      },
      curve: function(pts, o) {
        o = o || {};
        if (!pts || pts.length < 2) return;
        var col = resolveColor(o.color || 'blue');
        var baseY = sy(Math.max(yMin, Math.min(yMax, o.baseY !== undefined ? o.baseY : 0)));
        if (o.fillUnder) {
          ctx.save();
          var grad = ctx.createLinearGradient(0, top, 0, baseY);
          grad.addColorStop(0, col);
          grad.addColorStop(1, resolveColor('stage-bg'));
          ctx.globalAlpha = typeof o.fillUnder === 'number' ? o.fillUnder : 0.13;
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.moveTo(sx(pts[0][0]), baseY);
          for (var i = 0; i < pts.length; i++) ctx.lineTo(sx(pts[i][0]), sy(pts[i][1]));
          ctx.lineTo(sx(pts[pts.length - 1][0]), baseY);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = o.width || 2.8;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (o.alpha !== undefined) ctx.globalAlpha = o.alpha;
        if (o.dashed) ctx.setLineDash(Array.isArray(o.dashed) ? o.dashed : [6, 5]);
        if (o.glow) {
          ctx.shadowColor = col;
          ctx.shadowBlur = 10;
        }
        ctx.beginPath();
        for (var j = 0; j < pts.length; j++) {
          var cx = sx(pts[j][0]), cy = sy(pts[j][1]);
          if (j === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
        }
        ctx.stroke();
        ctx.restore();
      },
      vector: function(x1, y1, x2, y2, o) {
        o = o || {};
        var col = resolveColor(o.color || 'red');
        var p1x = sx(x1), p1y = sy(y1), p2x = sx(x2), p2y = sy(y2);
        var dx = p2x - p1x, dy = p2y - p1y;
        var len = Math.hypot(dx, dy);
        if (len < 2) return;
        var ang = Math.atan2(dy, dx);
        var head = o.head || 9;
        ctx.save();
        ctx.strokeStyle = col;
        ctx.fillStyle = col;
        ctx.lineWidth = o.width || 2.4;
        ctx.lineCap = 'round';
        if (o.dashed) ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(p1x, p1y);
        ctx.lineTo(p2x - Math.cos(ang) * (head * 0.72), p2y - Math.sin(ang) * (head * 0.72));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(p2x, p2y);
        ctx.lineTo(p2x - Math.cos(ang - 0.36) * head, p2y - Math.sin(ang - 0.36) * head);
        ctx.lineTo(p2x - Math.cos(ang + 0.36) * head, p2y - Math.sin(ang + 0.36) * head);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        if (o.label) {
          var nx = -Math.sin(ang) * 14, ny = Math.cos(ang) * 14;
          var lx = p2x + Math.cos(ang) * 6 + (o.dx !== undefined ? o.dx : nx * 0.5);
          var ly = p2y + Math.sin(ang) * 6 + (o.dy !== undefined ? o.dy : ny * 0.5);
          drawTextPill(lx, ly, o.label, { color: col, align: o.align || 'left' });
        }
      },
      point: function(x, y, o) {
        o = o || {};
        var col = resolveColor(o.color || 'amber');
        var px = sx(x), py = sy(y);
        var r = o.r || 5.2;
        if (o.dropX) {
          this.line(x, y, x, Math.max(yMin, 0), { color: o.color || 'gray', width: 1.2, dashed: [4, 4], alpha: 0.65 });
        }
        if (o.dropY) {
          this.line(x, y, Math.max(xMin, 0), y, { color: o.color || 'gray', width: 1.2, dashed: [4, 4], alpha: 0.65 });
        }
        ctx.save();
        // Soft outer halo
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.18;
        ctx.beginPath(); ctx.arc(px, py, r + 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        // Core dot with crisp ring
        ctx.fillStyle = o.hollow ? resolveColor('surface') : col;
        ctx.strokeStyle = o.hollow ? col : resolveColor('surface');
        ctx.lineWidth = o.hollow ? 2.4 : 2;
        ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.restore();
        if (o.label) {
          var dx = o.dx !== undefined ? o.dx : 0;
          var dy = o.dy !== undefined ? o.dy : -16;
          drawTextPill(px + dx, py + dy, o.label, { color: o.labelColor || 'ink', align: o.align || 'center' });
        }
      },
      angle: function(cx, cy, rPx, startRad, endRad, o) {
        o = o || {};
        var col = resolveColor(o.color || 'red');
        var px = sx(cx), py = sy(cy);
        var a1 = -startRad, a2 = -endRad;
        ctx.save();
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.14;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.arc(px, py, rPx, a1, a2, a2 < a1);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(px, py, rPx, a1, a2, a2 < a1);
        ctx.stroke();
        ctx.restore();
        if (o.label) {
          var mid = (startRad + endRad) / 2;
          var lr = rPx + 18;
          drawTextPill(px + Math.cos(mid) * lr, py - Math.sin(mid) * lr, o.label, { color: col, align: 'center', size: 11.5 });
        }
      },
      ball: function(x, y, o) {
        o = o || {};
        var col = resolveColor(o.color || 'blue');
        var px = sx(x), py = sy(y);
        var r = o.r || 7;
        ctx.save();
        ctx.fillStyle = col;
        ctx.globalAlpha = 0.22;
        ctx.beginPath(); ctx.arc(px, py, r + 5, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
        var g = ctx.createRadialGradient(px - r * 0.3, py - r * 0.3, r * 0.15, px, py, r);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.32, col);
        g.addColorStop(1, col);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      },
      text: function(x, y, label, o) {
        o = o || {};
        drawTextPill(sx(x) + (o.dx || 0), sy(y) + (o.dy || 0), label, o);
      }
    };
  }

  window.LO = {
    get theme() { return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'; },
    color: resolveColor,
    hiDpi: hiDpi,
    plot: createPlot,
    resize: measureHeight,
    onTheme: function(fn) {
      if (typeof fn === 'function') themeListeners.push(fn);
      return function() {
        var idx = themeListeners.indexOf(fn);
        if (idx >= 0) themeListeners.splice(idx, 1);
      };
    }
  };

  function captureSnapshot(requestId) {
    try {
      var canvas = document.querySelector('#lo-root canvas');
      if (canvas) {
        post({ type: 'lo-visual:snapshot', requestId: requestId, dataUrl: canvas.toDataURL('image/png') });
        return;
      }
      var svg = document.querySelector('#lo-root svg');
      if (svg) {
        var rect = svg.getBoundingClientRect();
        var w = Math.max(320, Math.round(rect.width || 640));
        var h = Math.max(200, Math.round(rect.height || 360));
        var clone = svg.cloneNode(true);
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        clone.setAttribute('width', String(w));
        clone.setAttribute('height', String(h));
        var cs = getComputedStyle(document.documentElement);
        var vars = ['bg','surface','surface-2','stage-bg','card','border','rule','ink','ink-2','ink-3','muted',
          'accent','accent-strong','accent-soft','blue','blue-soft','green','green-soft','teal','teal-soft',
          'amber','orange','amber-soft','orange-soft','red','red-soft','purple','purple-soft','gray','gray-soft',
          'copper','copper-soft'];
        var varCss = ':root{' + vars.map(function(k){ return '--' + k + ':' + cs.getPropertyValue('--' + k).trim(); }).join(';') + '}';
        var styleEl = document.createElementNS('http://www.w3.org/2000/svg', 'style');
        styleEl.textContent = varCss + '\\ntext{font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif;}';
        clone.insertBefore(styleEl, clone.firstChild);
        var bgRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
        bgRect.setAttribute('width', '100%');
        bgRect.setAttribute('height', '100%');
        bgRect.setAttribute('fill', cs.getPropertyValue('--surface').trim() || '#ffffff');
        clone.insertBefore(bgRect, styleEl.nextSibling);
        var xml = new XMLSerializer().serializeToString(clone);
        var svgUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml);
        var img = new Image();
        img.onload = function() {
          var scale = 2;
          var c = document.createElement('canvas');
          c.width = w * scale;
          c.height = h * scale;
          var ctx = c.getContext('2d');
          ctx.scale(scale, scale);
          ctx.drawImage(img, 0, 0, w, h);
          post({ type: 'lo-visual:snapshot', requestId: requestId, dataUrl: c.toDataURL('image/png') });
        };
        img.onerror = function() {
          post({ type: 'lo-visual:snapshot', requestId: requestId, svgUrl: svgUrl });
        };
        img.src = svgUrl;
        return;
      }
      post({ type: 'lo-visual:snapshot', requestId: requestId, error: '当前图解没有可导出的图形' });
    } catch (err) {
      post({ type: 'lo-visual:snapshot', requestId: requestId, error: String(err && err.message || err) });
    }
  }

  window.addEventListener('message', function(event) {
    var data = event.data;
    if (!data || data.id !== INSTANCE_ID) return;
    if (data.type === 'lo-visual:theme' && (data.theme === 'light' || data.theme === 'dark')) {
      document.documentElement.dataset.theme = data.theme;
      paintAllRanges();
      themeListeners.forEach(function(fn) { try { fn(data.theme); } catch (_) {} });
      measureHeight();
    } else if (data.type === 'lo-visual:snapshot') {
      captureSnapshot(data.requestId);
    } else if (data.type === 'lo-visual:measure') {
      paintAllRanges();
      measureHeight();
    }
  });

  document.addEventListener('input', function(e) {
    if (e.target && e.target.type === 'range') paintRange(e.target);
    requestAnimationFrame(measureHeight);
  }, true);
  document.addEventListener('click', function() {
    requestAnimationFrame(function() { paintAllRanges(); measureHeight(); });
  }, true);

  if (typeof ResizeObserver !== 'undefined') {
    var ro = new ResizeObserver(function() { measureHeight(); });
    ro.observe(document.getElementById('lo-root'));
  }
  if (typeof MutationObserver !== 'undefined') {
    var mo = new MutationObserver(function() { paintAllRanges(); measureHeight(); });
    mo.observe(document.getElementById('lo-root'), { childList: true, subtree: true });
  }
  window.addEventListener('load', function() {
    paintAllRanges();
    measureHeight();
    setTimeout(function() { paintAllRanges(); measureHeight(); }, 150);
    setTimeout(measureHeight, 480);
  });
  setTimeout(function() { paintAllRanges(); measureHeight(); }, 30);
`;

export function buildVisualSandboxDoc(spec: VisualSpec, options: BuildVisualSandboxOptions): string {
  const theme: VisualThemeMode = options.theme === 'dark' ? 'dark' : 'light';
  const idLiteral = JSON.stringify(options.instanceId);
  const compactClass = options.compact ? ' class="is-compact"' : '';
  const userCss = spec.styles ? `\n<style id="lo-user-style">\n${safeInlineStyle(spec.styles)}\n</style>` : '';
  const userScript = spec.scripts
    ? `\n<script>\n(function(){\n  try {\n${safeInlineScript(spec.scripts)}\n  } catch (err) {\n    window.__loReportError(err);\n  }\n  setTimeout(function(){ window.LO && window.LO.resize(); }, 20);\n})();\n</script>`
    : '';

  return `<!doctype html>
<html lang="zh-CN" data-theme="${theme}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:;" />
<style id="lo-design-system">${DESIGN_SYSTEM_CSS}</style>${userCss}
</head>
<body${compactClass}>
<div id="lo-root">${spec.bodyHtml}</div>
<div id="lo-runtime-error" role="alert"></div>
<script>
(function() {
  var INSTANCE_ID = ${idLiteral};
${RUNTIME_BRIDGE_JS}
})();
</script>${userScript}
</body>
</html>`;
}
