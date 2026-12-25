// Pure static figure renderers (safe inline SVG strings) for handouts and PDF output.
// Delegates all 2D geometry, layout and label placement to `visual/engine2d.ts` so screen
// and print figures stay 100% consistent.

import {
  cleanDiagramLabel,
  parseDiagramSpec,
  type DiagramColor,
  type DiagramSpec
} from './diagram';
import { buildDiagramScene, STATIC_DIAGRAM_THEME, type RenderShape } from './visual/engine2d';
import {
  parseScene3DSpec,
  renderScene3DSvgString,
  scene3DCameraForStep,
  scene3DParamsForStep,
  scene3DVisibleIdsForStep,
  type Scene3DSpec
} from './scene3d';

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function num(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '0';
  return (Math.round(value * 10) / 10).toFixed(1);
}

function serializeShape(shape: RenderShape): string {
  const dash = shape.dashed ? ' stroke-dasharray="5 4"' : '';
  const opacity = shape.opacity !== undefined ? ` opacity="${shape.opacity.toFixed(2)}"` : '';
  if (shape.kind === 'line') {
    return `<line x1="${num(shape.x1)}" y1="${num(shape.y1)}" x2="${num(shape.x2)}" y2="${num(shape.y2)}" stroke="${esc(shape.stroke ?? '#667085')}" stroke-width="${(shape.strokeWidth ?? 1.5).toFixed(1)}" stroke-linecap="round"${dash}${opacity} />`;
  }
  if (shape.kind === 'polyline') {
    return `<polyline points="${esc(shape.points ?? '')}" fill="none" stroke="${esc(shape.stroke ?? '#2f7d65')}" stroke-width="${(shape.strokeWidth ?? 1.8).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"${dash}${opacity} />`;
  }
  if (shape.kind === 'path') {
    return `<path d="${esc(shape.d ?? '')}" fill="${esc(shape.fill ?? 'none')}" stroke="${esc(shape.stroke ?? '#2f7d65')}" stroke-width="${(shape.strokeWidth ?? 1.8).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"${dash}${opacity} />`;
  }
  if (shape.kind === 'polygon') {
    const stroke = shape.stroke ? ` stroke="${esc(shape.stroke)}" stroke-width="${(shape.strokeWidth ?? 1).toFixed(1)}"` : '';
    const fillOpacity = shape.opacity !== undefined ? ` fill-opacity="${shape.opacity.toFixed(2)}"` : '';
    return `<polygon points="${esc(shape.points ?? '')}" fill="${esc(shape.fill ?? '#2f7d65')}"${fillOpacity}${stroke} />`;
  }
  if (shape.kind === 'circle') {
    return `<circle cx="${num(shape.cx)}" cy="${num(shape.cy)}" r="${num(shape.r)}" fill="${esc(shape.fill ?? '#2f7d65')}" stroke="${esc(shape.stroke ?? '#2f7d65')}" stroke-width="${(shape.strokeWidth ?? 1.5).toFixed(1)}"${opacity} />`;
  }
  const rx = shape.rx !== undefined ? ` rx="${num(shape.rx)}"` : ' rx="4"';
  const fillOpacity = shape.opacity !== undefined && shape.fill && shape.fill !== '#ffffff' ? ` fill-opacity="${shape.opacity.toFixed(2)}"` : '';
  return `<rect x="${num(shape.x)}" y="${num(shape.y)}" width="${num(shape.width)}" height="${num(shape.height)}"${rx} fill="${esc(shape.fill ?? '#ffffff')}"${fillOpacity} stroke="${esc(shape.stroke ?? '#667085')}" stroke-width="${(shape.strokeWidth ?? 1).toFixed(1)}"${fillOpacity ? '' : opacity} />`;
}

/** Renders one validated 2D diagram into a standalone SVG string. */
export interface StaticDiagramSvgOptions {
  width?: number;
  height?: number;
  stepIndex?: number;
  params?: Record<string, number>;
  hideLabels?: boolean;
  palette?: Partial<Record<DiagramColor, string>>;
}

export function renderDiagramSvgString(spec: DiagramSpec, options: StaticDiagramSvgOptions = {}): string {
  const W = options.width ?? 480;
  const H = options.height ?? 330;
  const rawStep = options.stepIndex ?? 0;
  const overview = rawStep < 0;
  const stepIndex = overview ? -1 : Math.max(0, Math.min(spec.steps.length - 1, rawStep));
  const params: Record<string, number> = {
    ...Object.fromEntries(spec.params.map((p) => [p.id, p.value])),
    ...(options.params ?? {})
  };
  if (!overview) {
    for (let i = 0; i <= stepIndex && i < spec.steps.length; i++) {
      const step = spec.steps[i];
      if (step.params) Object.assign(params, step.params);
    }
  }
  const hasVisibility = spec.steps.some((step) => step.show?.length || step.hide?.length);
  const visibleIds = (() => {
    if (!hasVisibility || overview) return null;
    const ids = new Set<string>();
    for (const el of spec.elements) if (el.id) ids.add(el.id);
    for (let i = 0; i <= stepIndex && i < spec.steps.length; i++) {
      for (const id of spec.steps[i].hide ?? []) ids.delete(id);
      for (const id of spec.steps[i].show ?? []) ids.add(id);
    }
    return ids;
  })();
  let labelsHidden = false;
  if (options.hideLabels !== undefined) labelsHidden = options.hideLabels;
  else {
    labelsHidden = Boolean(spec.hideLabels);
    if (!overview) {
      for (let i = 0; i <= stepIndex && i < spec.steps.length; i++) {
        if (spec.steps[i].hideLabels !== undefined) labelsHidden = Boolean(spec.steps[i].hideLabels);
      }
    }
  }

  const scene = buildDiagramScene(spec, {
    width: W,
    height: H,
    params,
    visibleIds,
    labelsHidden,
    showTicks: spec.density === 'detailed',
    showAllLabels: true,
    theme: STATIC_DIAGRAM_THEME,
    paletteOverride: options.palette
  });

  const parts: string[] = [
    `<rect x="0" y="0" width="${W}" height="${H}" rx="10" fill="${esc(scene.background)}" />`
  ];
  for (const shape of scene.shapes) parts.push(serializeShape(shape));
  for (const label of scene.labels) {
    parts.push(`<text x="${num(label.x)}" y="${num(label.y)}" text-anchor="${label.anchor}" fill="${esc(label.color ?? STATIC_DIAGRAM_THEME.ink)}" stroke="${esc(scene.halo)}" stroke-width="3" stroke-linejoin="round" stroke-opacity="0.9" paint-order="stroke" font-size="${label.size}" font-weight="${label.weight}">${esc(label.text)}</text>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(spec.title ?? '教学图')}" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif">${parts.join('')}</svg>`;
}

export interface StaticFigurePanel {
  svg: string;
  label?: string;
}

export interface StaticFigureData {
  kind: StaticFigureKind;
  title?: string;
  caption?: string;
  panels: StaticFigurePanel[];
}

function figureCaption(title: string | undefined, caption: string | undefined): string {
  const bits: string[] = [];
  if (title?.trim()) bits.push(`<strong>${esc(title.trim())}</strong>`);
  if (caption?.trim()) bits.push(esc(caption.trim()));
  return bits.length ? `<figcaption>${bits.join(' · ')}</figcaption>` : '';
}

function panelsHtml(data: StaticFigureData): string {
  const panels = data.panels.map((panel) => {
    const label = panel.label ? `<div class="lo-figure-step">${esc(panel.label)}</div>` : '';
    return `<div class="lo-figure-panel">${panel.svg}${label}</div>`;
  });
  const gridClass = panels.length > 1
    ? `lo-figure-grid is-multi${data.kind === 'scene3d' ? ' is-scene3d' : ''}`
    : 'lo-figure-grid';
  return `<figure class="lo-figure lo-figure-${data.kind === 'scene3d' ? 'scene3d' : 'diagram'}"><div class="${gridClass}">${panels.join('')}</div>${figureCaption(data.title, data.caption)}</figure>`;
}

export function diagramStaticFigureData(spec: DiagramSpec, options: { width?: number; height?: number } = {}): StaticFigureData {
  const width = options.width ?? 440;
  const height = options.height ?? 300;
  const stepTotal = spec.steps.length;
  let panelSteps: number[] = [0];
  if (stepTotal > 1) {
    if (stepTotal === 2) panelSteps = [0, 1];
    else panelSteps = [0, Math.floor((stepTotal - 1) / 2), stepTotal - 1];
  }
  const panels = panelSteps.map((stepIndex) => {
    const svg = renderDiagramSvgString(spec, { width, height, stepIndex, hideLabels: false });
    const step = spec.steps[stepIndex];
    const label = step ? `第 ${stepIndex + 1} 步：${cleanDiagramLabel(step.label, 42)}` : undefined;
    return { svg, label };
  });
  return { kind: 'diagram', title: spec.title, caption: spec.caption, panels };
}

/** Renders a 2D diagram as one panel per key step (at most 3) for static handouts/PDF. */
export function renderDiagramStaticFigure(spec: DiagramSpec, options: { width?: number; height?: number } = {}): string {
  return panelsHtml(diagramStaticFigureData(spec, options));
}

export function scene3DStaticFigureData(spec: Scene3DSpec, options: { width?: number; height?: number } = {}): StaticFigureData {
  const width = options.width ?? 420;
  const height = options.height ?? 310;
  const finalStep = Math.max(0, spec.steps.length - 1);
  const params = scene3DParamsForStep(spec, finalStep);
  const visibleIds = scene3DVisibleIdsForStep(spec, finalStep);
  const baseCamera = scene3DCameraForStep(spec, finalStep);
  const views = spec.views?.length
    ? spec.views.slice(0, 3)
    : [
        { label: '默认视角', yaw: baseCamera.yaw, pitch: baseCamera.pitch, zoom: baseCamera.zoom },
        { label: '俯视投影', yaw: 0, pitch: 82, zoom: baseCamera.zoom },
        { label: '正面', yaw: 0, pitch: 0, zoom: baseCamera.zoom }
      ];
  const panels = views.map((view) => {
    const camera = { yaw: view.yaw, pitch: view.pitch, zoom: view.zoom ?? 1 };
    const svg = renderScene3DSvgString(spec, {
      width,
      height,
      params,
      visibleIds,
      camera,
      showAllLabels: false,
      showLabels: true,
      background: '#ffffff'
    });
    return { svg, label: view.label ?? '视角' };
  });
  return { kind: 'scene3d', title: spec.title, caption: spec.caption, panels };
}

/** Renders a 3D scene as a static multi-view figure (default view, top projection, front) for PDF. */
export function renderScene3DStaticFigure(spec: Scene3DSpec, options: { width?: number; height?: number } = {}): string {
  return panelsHtml(scene3DStaticFigureData(spec, options));
}

export type StaticFigureKind = 'diagram' | 'scene3d';
export type StaticFigureRender = { ok: true; html: string } | { ok: false; error: string };
export type StaticFigurePanelsResult = { ok: true; data: StaticFigureData } | { ok: false; error: string };

/** Decodes a `data-lo-diagram` / `data-lo-scene3d` or block figure JSON payload into panel data. */
export function renderStaticFigurePanels(kind: StaticFigureKind, raw: string): StaticFigurePanelsResult {
  const text = raw.trim();
  if (!text) return { ok: false, error: '图形数据为空' };
  if (kind === 'diagram') {
    const parsed = parseDiagramSpec(text);
    if (!parsed.ok) return parsed;
    return { ok: true, data: diagramStaticFigureData(parsed.spec) };
  }
  const parsed = parseScene3DSpec(text);
  if (!parsed.ok) return parsed;
  return { ok: true, data: scene3DStaticFigureData(parsed.spec) };
}

/** Decodes a `data-lo-diagram` / `data-lo-scene3d` HTML attribute or block spec into a static figure. */
export function renderStaticFigureDataAttr(kind: StaticFigureKind, raw: string): StaticFigureRender {
  const result = renderStaticFigurePanels(kind, raw);
  if (!result.ok) return result;
  return { ok: true, html: panelsHtml(result.data) };
}

/** Helper for print-html: returns fallback note HTML when raw JSON is invalid. */
export function renderStatementFigure(kind: StaticFigureKind, raw: string): string {
  const result = renderStaticFigureDataAttr(kind, raw);
  if (result.ok) return result.html;
  return `<div class="lo-figure-error" role="note">图形数据无效：${esc(result.error)}</div>`;
}
