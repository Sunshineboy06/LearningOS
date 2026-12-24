export type LocalSaveResult =
  | { status: 'saved'; name: string; path?: string }
  | { status: 'cancelled' }
  | { status: 'downloaded'; name: string };

interface WritableLike {
  write(data: Blob): Promise<void>;
  close(): Promise<void>;
}

interface FileHandleLike {
  name?: string;
  createWritable(): Promise<WritableLike>;
}

type SaveFilePicker = (options: { suggestedName?: string }) => Promise<FileHandleLike>;

export function fileNameOf(path: string): string {
  const name = path.split(/[\\/]/).filter(Boolean).pop();
  return name || path || '文件';
}

export function mimeForFileName(name: string): string {
  const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'html' || ext === 'htm') return 'text/html;charset=utf-8';
  if (ext === 'md' || ext === 'markdown') return 'text/markdown;charset=utf-8';
  if (ext === 'json') return 'application/json;charset=utf-8';
  if (ext === 'csv') return 'text/csv;charset=utf-8';
  if (['txt', 'py', 'js', 'mjs', 'ts', 'css', 'xml', 'yml', 'yaml', 'sql', 'log', 'tex', 'json'].includes(ext)) {
    return 'text/plain;charset=utf-8';
  }
  return 'application/octet-stream';
}

/**
 * Saves bytes to a local file chosen by the user. Uses the native save dialog
 * (File System Access API, available in Chromium/Edge WebView2); when it is not
 * available or fails for a non-cancel reason, falls back to a normal browser download.
 */
export async function saveFileToLocal(bytes: Uint8Array | string, pathOrName: string, mime?: string): Promise<LocalSaveResult> {
  const name = fileNameOf(pathOrName);
  const type = mime || mimeForFileName(name);
  const blob = typeof bytes === 'string'
    ? new Blob([bytes], { type })
    : new Blob([bytes.slice().buffer], { type });
  const win = typeof window !== 'undefined'
    ? (window as unknown as { showSaveFilePicker?: SaveFilePicker })
    : undefined;
  if (win && typeof win.showSaveFilePicker === 'function') {
    try {
      const handle = await win.showSaveFilePicker({ suggestedName: name });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return { status: 'saved', name: handle.name || name };
    } catch (error) {
      if (error && typeof error === 'object' && (error as { name?: string }).name === 'AbortError') {
        return { status: 'cancelled' };
      }
      // Fall through to a regular download when the native picker cannot be used.
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return { status: 'downloaded', name };
}

/**
 * Saves a file from the Ice workspace to a location the user picks in the desktop shell.
 * Uses the native Windows "Save As" dialog through Tauri; other environments or older desktop
 * builds fall back to the browser picker/download path.
 */
export async function saveWorkspaceFileAs(
  path: string,
  bytes: Uint8Array | string,
  suggestedName?: string,
  mime?: string
): Promise<LocalSaveResult> {
  const name = fileNameOf(suggestedName || path);
  const inDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  if (inDesktop) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const destination = await invoke<string | null>('save_workspace_file_as', {
        path,
        suggestedName: name
      });
      if (destination === null || destination === undefined) return { status: 'cancelled' };
      return { status: 'saved', name: fileNameOf(destination), path: destination };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error ?? '');
      if (!/not found|not implemented|不支持系统另存为/i.test(message)) throw error;
      // Older desktop builds: continue with the web fallback below.
    }
  }
  return saveFileToLocal(bytes, suggestedName || path, mime);
}

export function localSaveNotice(result: LocalSaveResult): string {
  if (result.status === 'saved') return `已保存到本地：${result.path || result.name}`;
  if (result.status === 'downloaded') return `已开始下载：${result.name}（可在浏览器下载目录查看）`;
  return '';
}
