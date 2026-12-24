// Browser-only helper for exporting one self-contained local SVG figure.
// The SVG string must come from renderDiagramSvgString / renderScene3DSvgString (no scripts or external links).

export function safeFigureFilename(title: string | undefined, fallback = '图示'): string {
  const base = (title ?? '').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || fallback;
  return base.toLowerCase().endsWith('.svg') ? base : `${base}.svg`;
}

export function downloadSvgFigure(svg: string, filename: string): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') return false;
  try {
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    if (typeof URL.revokeObjectURL === 'function') setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}