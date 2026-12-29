import {
  type DesktopConfig,
  desktopServiceOrigin,
  getCachedDesktopConfig,
  getDesktopConfig,
  isDesktopShell,
  isTauriOrigin
} from './desktop-env';

export {
  type DesktopConfig,
  desktopServiceOrigin,
  getCachedDesktopConfig,
  getDesktopConfig,
  isDesktopShell,
  isTauriOrigin
};

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.srt': 'application/x-subrip',
  '.vtt': 'text/vtt'
};

const DOC_IMPORT_EXTS = new Set(['.pdf', '.docx', '.pptx', '.ppt', '.xlsx', '.csv', '.txt', '.md', '.html', '.htm']);

let initPromise: Promise<void> | null = null;

const companionListeners = new Set<() => void>();
const fileDropListeners: Array<(files: File[]) => boolean | void | Promise<boolean | void>> = [];

async function currentWindow() {
  if (!isDesktopShell()) return null;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow();
}

export async function minimizeWindow(): Promise<void> {
  const win = await currentWindow();
  await win?.minimize();
}

export async function toggleMaximizeWindow(): Promise<void> {
  const win = await currentWindow();
  await win?.toggleMaximize();
}

export async function isWindowMaximized(): Promise<boolean> {
  const win = await currentWindow();
  return win ? win.isMaximized() : false;
}

export async function closeWindow(): Promise<void> {
  const win = await currentWindow();
  await win?.close();
}

export async function startWindowDragging(): Promise<void> {
  const win = await currentWindow();
  await win?.startDragging();
}

export async function onWindowMaximizedChanged(cb: (maximized: boolean) => void): Promise<() => void> {
  const win = await currentWindow();
  if (!win) return () => {};
  let last = await win.isMaximized().catch(() => false);
  cb(last);
  const unlisten = await win.onResized(async () => {
    const next = await win.isMaximized().catch(() => last);
    if (next !== last) {
      last = next;
      cb(next);
    }
  });
  return unlisten;
}

const UI_ZOOM_KEY = 'lo.uiZoom';
export const UI_ZOOM_MIN = 0.8;
export const UI_ZOOM_MAX = 1.5;

export function normalizeUiZoom(scale: number): number {
  const clamped = Math.min(UI_ZOOM_MAX, Math.max(UI_ZOOM_MIN, Number.isFinite(scale) ? scale : 1));
  return Math.round(clamped * 1000) / 1000;
}

/** Convert a Ctrl+wheel delta into a continuous zoom-scale step (positive delta means zoom out). */
export function zoomDeltaFromWheel(deltaY: number, deltaMode = 0): number {
  if (!Number.isFinite(deltaY) || deltaY === 0) return 0;
  const unit = deltaMode === 1 ? 40 : deltaMode === 2 ? 800 : 1;
  const magnitude = Math.min(0.08, Math.max(0.005, Math.abs(deltaY) * unit * 0.0004));
  return Math.sign(deltaY) * magnitude;
}

export function nextDesktopUiZoom(current: number, deltaY: number, deltaMode = 0): number {
  return normalizeUiZoom(normalizeUiZoom(current) - zoomDeltaFromWheel(deltaY, deltaMode));
}

function storedUiZoom(): number {
  try {
    const raw = Number(localStorage.getItem(UI_ZOOM_KEY));
    if (Number.isFinite(raw) && raw >= UI_ZOOM_MIN && raw <= UI_ZOOM_MAX) return normalizeUiZoom(raw);
  } catch {
    // Storage unavailable: use 100%.
  }
  return 1;
}

/** Apply the user's interface zoom (100% by default) to the desktop webview. */
export async function setDesktopUiZoom(scale: number): Promise<void> {
  if (!isDesktopShell()) return;
  const safe = normalizeUiZoom(scale);
  try {
    const { getCurrentWebview } = await import('@tauri-apps/api/webview');
    await getCurrentWebview().setZoom(safe);
  } catch {
    // Older shells without the zoom permission keep 100%.
  }
}

/**
 * Windows display scaling changes the logical size of the work area while the configured
 * window size stays 1280x840 logical pixels. If that window would overflow the screen
 * (for example 1920x1080 at 150% scaling leaves only 720px of logical height), shrink it to
 * fit the available work area and center it.
 */
export async function fitDesktopWindowToScreen(): Promise<void> {
  if (!isDesktopShell()) return;
  try {
    const { getCurrentWindow, LogicalSize } = await import('@tauri-apps/api/window');
    const win = getCurrentWindow();
    if (await win.isMaximized().catch(() => false)) return;
    const availW = window.screen?.availWidth || 0;
    const availH = window.screen?.availHeight || 0;
    if (!availW || !availH) return;
    const margin = availW < 1000 ? 8 : 24;
    const maxW = Math.max(640, availW - margin * 2);
    const maxH = Math.max(440, availH - margin * 2);
    const currentW = window.outerWidth || 1280;
    const currentH = window.outerHeight || 840;
    if (currentW <= maxW && currentH <= maxH) return;
    await win.setSize(
      new LogicalSize(Math.round(Math.min(currentW, maxW)), Math.round(Math.min(currentH, maxH)))
    );
    await win.center();
  } catch {
    // Window API unavailable (tests / browser): nothing to fit.
  }
}

export function onDesktopOpenCompanion(cb: () => void): () => void {
  companionListeners.add(cb);
  if (isDesktopShell()) void initDesktopShell();
  return () => {
    companionListeners.delete(cb);
  };
}

export function onDesktopFileDrop(
  cb: (files: File[]) => boolean | void | Promise<boolean | void>
): () => void {
  fileDropListeners.push(cb);
  if (isDesktopShell()) void initDesktopShell();
  return () => {
    const idx = fileDropListeners.lastIndexOf(cb);
    if (idx >= 0) fileDropListeners.splice(idx, 1);
  };
}

function fileNameFromPath(filePath: string): string {
  const parts = filePath.split(/[/\\]/);
  return parts[parts.length - 1] || 'file';
}

function extFromName(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function inferMimeType(name: string): string {
  return MIME_BY_EXT[extFromName(name)] ?? 'application/octet-stream';
}

function logicalPoint(position: { x: number; y: number }): { x: number; y: number } {
  const dpr = typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
  return {
    x: Math.max(0, Math.min(window.innerWidth - 1, position.x / dpr)),
    y: Math.max(0, Math.min(window.innerHeight - 1, position.y / dpr))
  };
}

function dispatchSyntheticDrag(type: 'dragenter' | 'dragover' | 'dragleave' | 'drop', pos: { x: number; y: number }, files: File[]): boolean {
  const target = document.elementFromPoint(pos.x, pos.y) ?? document.body ?? document.documentElement;
  if (!target) return false;
  let dataTransfer: DataTransfer | undefined;
  try {
    dataTransfer = new DataTransfer();
    for (const file of files) dataTransfer.items.add(file);
  } catch {
    dataTransfer = undefined;
  }
  const event = new DragEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: pos.x,
    clientY: pos.y,
    dataTransfer
  });
  return !target.dispatchEvent(event);
}

async function readDroppedFiles(paths: string[]): Promise<File[]> {
  const { invoke } = await import('@tauri-apps/api/core');
  const files: File[] = [];
  for (const filePath of paths) {
    const name = fileNameFromPath(filePath);
    try {
      const data = await invoke<ArrayBuffer>('read_dropped_file', { path: filePath });
      files.push(new File([data], name, { type: inferMimeType(name) }));
    } catch {
      // Ignore folders or unreadable/oversized items individually.
    }
  }
  return files;
}

async function handleNativeDrop(paths: string[], position: { x: number; y: number }): Promise<void> {
  if (!paths.length) return;
  const files = await readDroppedFiles(paths);
  if (!files.length) return;

  for (let i = fileDropListeners.length - 1; i >= 0; i--) {
    const handled = await fileDropListeners[i](files);
    if (handled === true) return;
  }

  const pos = logicalPoint(position);
  if (dispatchSyntheticDrag('drop', pos, files)) return;

  // Fallback when dropped onto a page without its own drop zone (e.g. TodayView):
  const firstDoc = files.find((f) => DOC_IMPORT_EXTS.has(extFromName(f.name)));
  if (firstDoc) {
    try {
      const { importFile } = await import('./import');
      const article = await importFile(firstDoc, { readingNamespace: 'reading' });
      window.location.hash = `#/read/${encodeURIComponent(article.id)}`;
    } catch {
      // Let user import explicitly if parsing fails.
    }
  }
}

export function initDesktopShell(): Promise<void> {
  if (!isDesktopShell()) return Promise.resolve();
  if (initPromise) return initPromise;
  initPromise = (async () => {
    await getDesktopConfig();
    await fitDesktopWindowToScreen();
    await setDesktopUiZoom(storedUiZoom());
    // Ctrl + mouse wheel: continuous WebView zoom within 80%–150% (no fixed presets).
    let wheelTimer: ReturnType<typeof setTimeout> | undefined;
    const onZoomWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const current = storedUiZoom();
      const next = nextDesktopUiZoom(current, event.deltaY, event.deltaMode);
      if (next === current) return;
      try {
        localStorage.setItem(UI_ZOOM_KEY, String(next));
      } catch {
        // Storage unavailable: still zoom for this session.
      }
      window.dispatchEvent(new CustomEvent('lo:ui-zoom', { detail: { scale: next } }));
      if (wheelTimer) clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => {
        wheelTimer = undefined;
        void setDesktopUiZoom(storedUiZoom());
      }, 16);
    };
    window.addEventListener('wheel', onZoomWheel, { passive: false, capture: true });
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().onScaleChanged(() => {
        void fitDesktopWindowToScreen();
      });
    } catch {
      // Scale-change listener is optional.
    }
    try {
      const { listen } = await import('@tauri-apps/api/event');
      await listen('desktop:open-companion', () => {
        if (companionListeners.size > 0) {
          for (const cb of companionListeners) cb();
          return;
        }
        window.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'j',
            code: 'KeyJ',
            ctrlKey: true,
            bubbles: true,
            cancelable: true
          })
        );
      });
    } catch {
      // Ignore listener setup failure in non-Tauri contexts.
    }

    try {
      const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow');
      let lastPos = { x: 0, y: 0 };
      const hoverDummy = [new File([], 'drag')];
      await getCurrentWebviewWindow().onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === 'enter') {
          lastPos = logicalPoint(payload.position);
          dispatchSyntheticDrag('dragenter', lastPos, hoverDummy);
        } else if (payload.type === 'over') {
          lastPos = logicalPoint(payload.position);
          dispatchSyntheticDrag('dragover', lastPos, hoverDummy);
        } else if (payload.type === 'leave') {
          dispatchSyntheticDrag('dragleave', lastPos, hoverDummy);
        } else if (payload.type === 'drop') {
          dispatchSyntheticDrag('dragleave', logicalPoint(payload.position), hoverDummy);
          void handleNativeDrop(payload.paths, payload.position);
        }
      });
    } catch {
      // Ignore drag-drop setup failure in non-Tauri contexts.
    }
  })();
  return initPromise;
}
