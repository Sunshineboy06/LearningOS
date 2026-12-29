/**
 * 移动端阅读书架 · 本机文件导入 + 云端资料一键拉取 + 真原件 Blob 解析
 * 仅通过 src/lib 的公开导出工作，不直接触碰 IndexedDB 或 companion 内部实现。
 */
import * as libApi from '../../../lib';
import type { Article } from '../../../lib';

export type MaterialRenderKind = 'pdf' | 'image' | 'text';

export interface MaterialBlobResult {
  blob: Blob;
  mimeType: string;
  fileName?: string;
  kind: MaterialRenderKind;
}

export interface LocalImportProgress {
  index: number;
  total: number;
  fileName: string;
}

export interface LocalImportFailure {
  fileName: string;
  message: string;
}

export interface LocalImportResult {
  imported: Article[];
  failed: LocalImportFailure[];
}

export interface CloudPullProgress {
  label: string;
  percent: number | null;
  stage?: string;
  done?: number;
  total?: number;
}

export const LOCAL_IMPORT_ACCEPT =
  '.pdf,.docx,.txt,.md,.markdown,.html,.htm,text/html,application/xhtml+xml,image/*';

const IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'bmp',
  'avif',
  'heic',
  'heif'
]);

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
  md: 'text/markdown',
  markdown: 'text/markdown',
  txt: 'text/plain',
  html: 'text/html',
  htm: 'text/html'
};

function extensionOf(name: string | undefined): string {
  if (!name) return '';
  const clean = name.toLowerCase();
  // Ignore URL query strings when guessing from a web source.
  const withoutQuery = clean.split(/[?#]/)[0];
  const slash = withoutQuery.lastIndexOf('/');
  const base = slash >= 0 ? withoutQuery.slice(slash + 1) : withoutQuery;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1) : '';
}

function guessMimeFromName(name: string | undefined): string | null {
  const ext = extensionOf(name);
  return ext ? MIME_BY_EXT[ext] ?? null : null;
}

export function classifyMaterialKind(input: {
  kind?: string;
  mimeType?: string;
  fileName?: string;
}): MaterialRenderKind {
  const mime = (input.mimeType ?? '').toLowerCase();
  const kind = (input.kind ?? '').toLowerCase();
  const ext = extensionOf(input.fileName);
  if (mime === 'application/pdf' || mime.includes('pdf') || kind === 'pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (mime.startsWith('image/') || kind === 'image' || IMAGE_EXTENSIONS.has(ext)) {
    return 'image';
  }
  return 'text';
}

function getLibFunction<T>(name: string): T | null {
  try {
    const api = libApi as unknown as Record<string, unknown>;
    const fn = api[name];
    return typeof fn === 'function' ? (fn as T) : null;
  } catch {
    return null;
  }
}

export function describeImportError(err: unknown): string {
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  if (err && typeof err === 'object') {
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message.trim();
  }
  if (typeof err === 'string' && err.trim()) return err.trim();
  return '无法导入该文件，请检查文件是否损坏或格式是否受支持';
}

/**
 * 读取资料原件并归一化为 Blob，供 PDF Canvas / 图片 Canvas 渲染器使用。
 * 无原件（纯文本文章或未缓存）时返回 null。
 */
export async function getMaterialBlob(articleId: string): Promise<MaterialBlobResult | null> {
  const id = articleId.trim();
  if (!id) return null;
  const readBlob = getLibFunction<
    (key: string) => Promise<
      | {
          data?: ArrayBuffer | Blob | ArrayBufferView | null;
          mimeType?: string;
          fileName?: string;
        }
      | undefined
    >
  >('getArticleBlob');
  if (!readBlob) return null;
  try {
    const record = await readBlob(id);
    const data = record?.data;
    if (!data) return null;
    const fileName = record?.fileName;
    const blobType = data instanceof Blob ? data.type : '';
    const mimeType =
      (record?.mimeType && record.mimeType.trim()) ||
      blobType ||
      guessMimeFromName(fileName) ||
      'application/octet-stream';
    const part = data instanceof Blob ? data : (data as BlobPart);
    const blob = new Blob([part], { type: mimeType });
    return {
      blob,
      mimeType,
      fileName,
      kind: classifyMaterialKind({ mimeType, fileName })
    };
  } catch {
    return null;
  }
}

/** 导入单个本机文件（PDF / DOCX / TXT / MD / 网页 / 图片），归入个人书架并缓存在本机。 */
export async function importLocalFile(file: File): Promise<Article> {
  const importFileFn = getLibFunction<(input: File, opts?: { readingNamespace?: 'reading' }) => Promise<Article>>(
    'importFile'
  );
  if (!importFileFn) throw new Error('当前环境不支持导入本机文件');
  return importFileFn(file, { readingNamespace: 'reading' });
}

export async function importLocalFiles(
  files: File[] | FileList,
  options: { onProgress?: (progress: LocalImportProgress) => void } = {}
): Promise<LocalImportResult> {
  const list = Array.from(files);
  const importFileFn = getLibFunction<
    (input: File, opts?: { readingNamespace?: 'reading' }) => Promise<Article>
  >('importFile');
  if (!importFileFn) throw new Error('当前环境不支持导入本机文件');
  const imported: Article[] = [];
  const failed: LocalImportFailure[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const file = list[i];
    const fileName = file.name || '未命名文件';
    options.onProgress?.({ index: i, total: list.length, fileName });
    try {
      const article = await importFileFn(file, { readingNamespace: 'reading' });
      if (article && article.id) imported.push(article);
    } catch (err) {
      failed.push({ fileName, message: describeImportError(err) });
    }
  }
  return { imported, failed };
}

/** 是否已与电脑伴侣配对（存在有效伴侣配置）。 */
export function isCompanionPaired(): boolean {
  const readConfig = getLibFunction<() => { endpoints?: unknown[] } | null | undefined>(
    'getCompanionConfig'
  );
  if (!readConfig) return false;
  try {
    const config = readConfig();
    if (!config) return false;
    if (Array.isArray(config.endpoints) && config.endpoints.length === 0) return false;
    return true;
  } catch {
    return false;
  }
}

/** 从电脑伴侣按需拉取单份资料（含原件）到本机，完成后即可直接阅读。 */
export async function pullArticleFromCompanion(
  articleId: string,
  options: { onProgress?: (progress: CloudPullProgress) => void } = {}
): Promise<{ articleId: string; transferredBytes?: number }> {
  const id = articleId.trim();
  if (!id) throw new Error('缺少要拉取的资料 ID');
  const syncFn = getLibFunction<
    (opts: {
      articleIds: string[];
      syncLearningData: boolean;
      downloadBinaries: boolean;
      onProgress: (p: {
        stage?: string;
        done?: number;
        total?: number;
        label?: string;
        loadedBytes?: number;
        totalBytes?: number;
      }) => void;
    }) => Promise<{ transferredBytes?: number } | undefined>
  >('syncSelectedFromCompanion');
  if (!syncFn) throw new Error('当前环境不支持从电脑伴侣拉取资料');
  const result = await syncFn({
    articleIds: [id],
    syncLearningData: false,
    downloadBinaries: true,
    onProgress: (p) => {
      const hasBytes =
        typeof p?.totalBytes === 'number' &&
        p.totalBytes > 0 &&
        typeof p?.loadedBytes === 'number';
      const percent = hasBytes
        ? Math.min(100, Math.round((p.loadedBytes! / p.totalBytes!) * 100))
        : null;
      options.onProgress?.({
        label: p?.label ?? `正在拉取资料（${(p?.done ?? 0) + 1}/${Math.max(1, p?.total ?? 1)}）`,
        percent,
        stage: p?.stage,
        done: p?.done,
        total: p?.total
      });
    }
  });
  return { articleId: id, transferredBytes: result?.transferredBytes };
}
