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

const DOC_IMPORT_EXTS = new Set(['.pdf', '.docx', '.pptx', '.xlsx', '.csv', '.txt', '.md', '.html', '.htm']);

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
      const article = await importFile(firstDoc);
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
