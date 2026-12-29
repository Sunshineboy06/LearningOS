import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount } from 'svelte';

const api = vi.hoisted(() => ({
  classifyShelfArticle: (article: {
    spaceId?: string;
    sourceType?: string;
    readingNamespace?: string;
    roleOverride?: string;
  }) => {
    if (article.spaceId || ['textbook', 'slides', 'notes', 'exercise'].includes(article.sourceType ?? '')) {
      return 'course';
    }
    if (article.readingNamespace === 'english' || article.roleOverride === 'english-reading') {
      return 'english';
    }
    return 'other';
  },
  importFile: vi.fn(),
  getArticleBlob: vi.fn(),
  getCompanionConfig: vi.fn(),
  syncSelectedFromCompanion: vi.fn(),
  listArticles: vi.fn(),
  listLocalArticleIds: vi.fn(),
  listSpaces: vi.fn(),
  getArticle: vi.fn(),
  getArticlePages: vi.fn(),
  getArticleSummary: vi.fn(),
  lookup: vi.fn(),
  getSavedWord: vi.fn(),
  saveWord: vi.fn(),
  unsaveWord: vi.fn()
}));

const toast = vi.hoisted(() => ({
  info: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn()
}));

const android = vi.hoisted(() => ({
  hapticCalls: [] as string[],
  immersiveCalls: [] as boolean[],
  stopSpeakingCalls: 0
}));

vi.mock('../../../lib', () => api);
vi.mock('../../theme/toast.svelte', () => ({ mobileToast: toast }));

import MobileReadingView from '../../views/MobileReadingView.svelte';
import {
  LOCAL_IMPORT_ACCEPT,
  classifyMaterialKind,
  describeImportError,
  getMaterialBlob,
  importLocalFile,
  importLocalFiles,
  isCompanionPaired,
  pullArticleFromCompanion
} from './mobileFileImporter';

let mounted: ReturnType<typeof mount> | null = null;

function makeArticle(overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  return {
    id: 'art-1',
    title: '资料',
    kind: 'markdown',
    wordCount: 0,
    createdAt: now,
    updatedAt: now,
    progress: 0,
    ...overrides
  };
}

function resetApi() {
  for (const fn of Object.values(api)) {
    if (typeof (fn as { mockReset?: unknown }).mockReset === 'function') {
      (fn as { mockReset: () => void }).mockReset();
    }
  }
  for (const fn of Object.values(toast)) fn.mockReset();
  android.hapticCalls.length = 0;
  android.immersiveCalls.length = 0;
  android.stopSpeakingCalls = 0;
}

function mountReadingView(overrides: Record<string, unknown> = {}) {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const props = {
    formFactor: 'phone' as const,
    onNavigate: vi.fn(),
    onOpenIce: vi.fn(),
    onImmersiveChange: vi.fn(),
    ...overrides
  };
  mounted = mount(MobileReadingView, { target, props: props as any });
  flushSync();
  return { target, props };
}

async function waitUntil(condition: () => boolean, timeoutMs = 2000) {
  const started = Date.now();
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error('等待条件超时');
    await tick();
    await new Promise((resolve) => setTimeout(resolve, 5));
    flushSync();
  }
}

beforeEach(() => {
  resetApi();
  api.listArticles.mockResolvedValue([]);
  api.listLocalArticleIds.mockResolvedValue(new Set<string>());
  api.listSpaces.mockResolvedValue([]);
  api.getCompanionConfig.mockReturnValue(null);
  api.getArticle.mockResolvedValue(undefined);
  api.getArticlePages.mockResolvedValue([]);
  api.getArticleSummary.mockResolvedValue(undefined);
  api.getArticleBlob.mockResolvedValue(undefined);
  window.__LO_ANDROID__ = {
    haptic: (pattern: string) => {
      android.hapticCalls.push(pattern);
    },
    setImmersiveMode: (enabled: boolean) => {
      android.immersiveCalls.push(enabled);
    },
    stopSpeaking: () => {
      android.stopSpeakingCalls += 1;
    }
  };
});

afterEach(() => {
  if (mounted) {
    unmount(mounted);
    mounted = null;
  }
  document.body.innerHTML = '';
  localStorage.clear();
  delete window.__LO_ANDROID__;
});

describe('mobileFileImporter · 文件类型与错误描述', () => {
  it('accepts PDF / Word / TXT / Markdown / HTML / images for local import', () => {
    for (const token of ['.pdf', '.docx', '.txt', '.md', '.html', '.htm', 'text/html', 'image/*']) {
      expect(LOCAL_IMPORT_ACCEPT).toContain(token);
    }
  });

  it('classifies PDF, image and text materials from mime, kind or file extension', () => {
    expect(classifyMaterialKind({ mimeType: 'application/pdf' })).toBe('pdf');
    expect(classifyMaterialKind({ kind: 'pdf' })).toBe('pdf');
    expect(classifyMaterialKind({ fileName: 'Chapter 1.PDF?download=1' })).toBe('pdf');

    expect(classifyMaterialKind({ mimeType: 'image/webp' })).toBe('image');
    expect(classifyMaterialKind({ kind: 'image' })).toBe('image');
    expect(classifyMaterialKind({ fileName: 'board.HEIC' })).toBe('image');

    expect(classifyMaterialKind({ fileName: 'notes.md' })).toBe('text');
    expect(classifyMaterialKind({ fileName: 'handout.docx' })).toBe('text');
    expect(classifyMaterialKind({ mimeType: 'text/plain', fileName: 'readme.txt' })).toBe('text');
    expect(classifyMaterialKind({})).toBe('text');
  });

  it('normalizes unknown thrown values into a readable Chinese message', () => {
    expect(describeImportError(new Error('  文件已损坏  '))).toBe('文件已损坏');
    expect(describeImportError({ message: '导入失败' })).toBe('导入失败');
    expect(describeImportError('网络中断')).toBe('网络中断');
    expect(describeImportError(undefined)).toContain('无法导入该文件');
  });
});

describe('mobileFileImporter · getMaterialBlob 原件读取', () => {
  it('normalizes ArrayBuffer / typed array records into a typed Blob', async () => {
    api.getArticleBlob.mockResolvedValue({
      data: new Uint8Array([1, 2, 3, 4]),
      mimeType: 'application/pdf',
      fileName: 'lecture.pdf'
    });

    const result = await getMaterialBlob('a-pdf');

    expect(api.getArticleBlob).toHaveBeenCalledWith('a-pdf');
    expect(result?.kind).toBe('pdf');
    expect(result?.mimeType).toBe('application/pdf');
    expect(result?.fileName).toBe('lecture.pdf');
    expect(result?.blob).toBeInstanceOf(Blob);
    expect(result?.blob.size).toBe(4);
    expect(result?.blob.type).toBe('application/pdf');
  });

  it('keeps Blob inputs and infers mime type from the file name when needed', async () => {
    api.getArticleBlob.mockResolvedValueOnce({
      data: new Blob(['fake-image'], { type: 'image/png' }),
      fileName: 'board.png'
    });
    const fromBlob = await getMaterialBlob('a-image');
    expect(fromBlob?.kind).toBe('image');
    expect(fromBlob?.mimeType).toBe('image/png');
    expect(fromBlob?.blob.size).toBe(10);

    api.getArticleBlob.mockResolvedValueOnce({
      data: new ArrayBuffer(2),
      fileName: 'cover.webp'
    });
    const inferred = await getMaterialBlob('a-webp');
    expect(inferred?.kind).toBe('image');
    expect(inferred?.mimeType).toBe('image/webp');
  });

  it('returns null for empty ids, missing blobs and storage failures', async () => {
    expect(await getMaterialBlob('   ')).toBeNull();
    expect(api.getArticleBlob).not.toHaveBeenCalled();

    api.getArticleBlob.mockResolvedValueOnce(undefined);
    expect(await getMaterialBlob('a-missing')).toBeNull();

    api.getArticleBlob.mockResolvedValueOnce({ data: null });
    expect(await getMaterialBlob('a-empty')).toBeNull();

    api.getArticleBlob.mockRejectedValueOnce(new Error('idb failed'));
    expect(await getMaterialBlob('a-error')).toBeNull();
  });
});

describe('mobileFileImporter · 本机文件导入', () => {
  it('imports a single local file through lib.importFile', async () => {
    const file = new File(['# Notes'], 'notes.md', { type: 'text/markdown' });
    const imported = { id: 'art-1', title: 'notes' };
    api.importFile.mockResolvedValue(imported);

    await expect(importLocalFile(file)).resolves.toBe(imported);
    expect(api.importFile).toHaveBeenCalledWith(file, { readingNamespace: 'reading' });
  });

  it('imports multiple local files in order and reports progress and per-file failures', async () => {
    const first = new File(['pdf'], 'lesson.pdf', { type: 'application/pdf' });
    const broken = new File(['bad'], 'broken.docx');
    const third = new File(['# hi'], 'readme.md', { type: 'text/markdown' });
    api.importFile
      .mockResolvedValueOnce({ id: 'art-pdf', title: 'lesson' })
      .mockRejectedValueOnce(new Error('不支持的文档'))
      .mockResolvedValueOnce({ id: 'art-md', title: 'readme' });
    const progress: Array<{ index: number; total: number; fileName: string }> = [];

    const result = await importLocalFiles([first, broken, third], {
      onProgress: (item) => progress.push(item)
    });

    expect(api.importFile).toHaveBeenCalledTimes(3);
    expect(result.imported.map((item) => item.id)).toEqual(['art-pdf', 'art-md']);
    expect(result.failed).toEqual([{ fileName: 'broken.docx', message: '不支持的文档' }]);
    expect(progress).toEqual([
      { index: 0, total: 3, fileName: 'lesson.pdf' },
      { index: 1, total: 3, fileName: 'broken.docx' },
      { index: 2, total: 3, fileName: 'readme.md' }
    ]);
  });

  it('ignores empty import results and rejects when lib.importFile is unavailable', async () => {
    const file = new File(['x'], 'empty.pdf', { type: 'application/pdf' });
    api.importFile.mockResolvedValueOnce(null);
    const result = await importLocalFiles([file]);
    expect(result.imported).toEqual([]);
    expect(result.failed).toEqual([]);

    const original = api.importFile;
    (api as unknown as { importFile?: unknown }).importFile = undefined;
    try {
      await expect(importLocalFile(file)).rejects.toThrow('当前环境不支持导入本机文件');
      await expect(importLocalFiles([file])).rejects.toThrow('当前环境不支持导入本机文件');
    } finally {
      (api as unknown as { importFile?: unknown }).importFile = original;
    }
  });
});

describe('mobileFileImporter · 云端资料按需拉取即读', () => {
  it('detects whether a companion is paired from the saved config', () => {
    api.getCompanionConfig.mockReturnValueOnce(null);
    expect(isCompanionPaired()).toBe(false);

    api.getCompanionConfig.mockReturnValueOnce({ endpoints: [] });
    expect(isCompanionPaired()).toBe(false);

    api.getCompanionConfig.mockReturnValueOnce({
      endpoints: [{ kind: 'lan', url: 'http://192.168.1.8:5202' }]
    });
    expect(isCompanionPaired()).toBe(true);

    api.getCompanionConfig.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    expect(isCompanionPaired()).toBe(false);
  });

  it('pulls only the requested article binary and forwards download progress', async () => {
    let capturedOptions: Record<string, unknown> | null = null;
    api.syncSelectedFromCompanion.mockImplementation(async (options: Record<string, unknown>) => {
      capturedOptions = options;
      const onProgress = options.onProgress as (p: Record<string, unknown>) => void;
      onProgress({ stage: 'binaries', done: 0, total: 1, loadedBytes: 512, totalBytes: 1024, label: '传输原件' });
      return { transferredBytes: 1024 };
    });
    const progress: Array<{ label: string; percent: number | null }> = [];

    const result = await pullArticleFromCompanion('a-cloud', {
      onProgress: (item) => progress.push({ label: item.label, percent: item.percent })
    });

    expect(capturedOptions).toMatchObject({
      articleIds: ['a-cloud'],
      syncLearningData: false,
      downloadBinaries: true
    });
    expect(result).toEqual({ articleId: 'a-cloud', transferredBytes: 1024 });
    expect(progress).toEqual([{ label: '传输原件', percent: 50 }]);
  });

  it('falls back to a readable default label when progress has no byte counts', async () => {
    api.syncSelectedFromCompanion.mockImplementation(async (options: Record<string, unknown>) => {
      const onProgress = options.onProgress as (p: Record<string, unknown>) => void;
      onProgress({ done: 2, total: 4 });
      return {};
    });
    const progress: Array<{ label: string; percent: number | null }> = [];

    await pullArticleFromCompanion('  a-cloud  ', {
      onProgress: (item) => progress.push({ label: item.label, percent: item.percent })
    });

    expect(api.syncSelectedFromCompanion.mock.calls[0][0].articleIds).toEqual(['a-cloud']);
    expect(progress).toHaveLength(1);
    expect(progress[0].percent).toBeNull();
    expect(progress[0].label).toContain('3/4');
  });

  it('rejects empty article ids and propagates companion pull failures', async () => {
    await expect(pullArticleFromCompanion('   ')).rejects.toThrow('缺少要拉取的资料 ID');
    expect(api.syncSelectedFromCompanion).not.toHaveBeenCalled();

    api.syncSelectedFromCompanion.mockRejectedValueOnce(new Error('暂时无法连接电脑端'));
    await expect(pullArticleFromCompanion('a-cloud')).rejects.toThrow('暂时无法连接电脑端');
  });
});

describe('MobileReadingView · 本机导入 / 云端拉取即读 / 沉浸状态往返', () => {
  it('imports a local file, caches it and opens the reader with immersive mode enabled', async () => {
    const imported = makeArticle({ id: 'art-local', title: '本机笔记', kind: 'markdown' });
    api.importFile.mockResolvedValue(imported);
    api.getArticle.mockResolvedValue({
      id: 'art-local',
      title: '本机笔记',
      blocks: [{ text: 'Hello from the local file.' }]
    });

    const { target, props } = mountReadingView();
    await waitUntil(() => !target.querySelector('[data-state="loading"]'));

    const input = target.querySelector<HTMLInputElement>('input[data-import-input="true"]')!;
    expect(input).not.toBeNull();
    expect(input.getAttribute('accept')).toContain('.pdf');
    const file = new File(['# hello'], 'notes.md', { type: 'text/markdown' });
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();

    await waitUntil(() => target.querySelector('[data-reader-overlay="true"]') !== null);

    expect(api.importFile).toHaveBeenCalledWith(file, { readingNamespace: 'reading' });
    expect(android.immersiveCalls).toContain(true);
    expect(props.onImmersiveChange).toHaveBeenCalledWith(true);
    expect(toast.success).toHaveBeenCalled();
    expect(target.querySelector('.m-reading')?.getAttribute('data-reader-open')).toBe('true');
  });

  it('pulls a cloud article from a paired companion and opens it without leaving the shelf', async () => {
    const cloud = makeArticle({
      id: 'cloud-1',
      title: '云端讲义.pdf',
      kind: 'pdf',
      role: 'course-material',
      spaceId: 'space-1'
    });
    api.listArticles.mockResolvedValue([cloud]);
    api.listSpaces.mockResolvedValue([{ id: 'space-1', name: '数学分析' }]);
    api.getCompanionConfig.mockReturnValue({
      endpoints: [{ kind: 'lan', url: 'http://192.168.1.8:5202' }]
    });
    api.syncSelectedFromCompanion.mockImplementation(async (opts: Record<string, unknown>) => {
      const onProgress = opts.onProgress as (p: Record<string, unknown>) => void;
      onProgress({ stage: 'binaries', done: 0, total: 1, loadedBytes: 50, totalBytes: 100, label: '正在传输原件' });
      return { transferredBytes: 1024 };
    });
    api.getArticle.mockResolvedValue({ id: 'cloud-1', blocks: [{ text: '正文' }] });

    const { target, props } = mountReadingView();
    await waitUntil(() => target.querySelector('[data-article-id="cloud-1"]') !== null);

    target.querySelector<HTMLButtonElement>('[data-article-id="cloud-1"]')!.click();
    flushSync();
    const dialog = target.querySelector('[data-cloud-pull-dialog="true"]');
    expect(dialog).not.toBeNull();
    expect(api.syncSelectedFromCompanion).not.toHaveBeenCalled();

    target.querySelector<HTMLButtonElement>('[data-action="cloud-pull-confirm"]')!.click();
    flushSync();
    await waitUntil(() => target.querySelector('[data-reader-overlay="true"]') !== null);

    expect(api.syncSelectedFromCompanion).toHaveBeenCalledTimes(1);
    expect(api.syncSelectedFromCompanion.mock.calls[0][0]).toMatchObject({
      articleIds: ['cloud-1'],
      syncLearningData: false,
      downloadBinaries: true
    });
    expect(target.querySelector('[data-cloud-pull-dialog="true"]')).toBeNull();
    expect(android.immersiveCalls).toContain(true);
    expect(props.onImmersiveChange).toHaveBeenCalledWith(true);
    expect(target.querySelector('.m-reading')?.getAttribute('data-reader-open')).toBe('true');
  });

  it('restores non-immersive mode when leaving the reader and when unmounted while reading', async () => {
    const cached = makeArticle({
      id: 'cached-1',
      title: '已缓存文章',
      kind: 'article',
      role: 'course-material',
      spaceId: 'space-1'
    });
    api.listArticles.mockResolvedValue([cached]);
    api.listLocalArticleIds.mockResolvedValue(new Set(['cached-1']));
    api.getArticle.mockResolvedValue({
      id: 'cached-1',
      title: '已缓存文章',
      blocks: [{ text: 'First cached paragraph.' }]
    });

    const { target, props } = mountReadingView();
    await waitUntil(() => target.querySelector('[data-article-id="cached-1"]') !== null);

    target.querySelector<HTMLButtonElement>('[data-article-id="cached-1"]')!.click();
    flushSync();
    expect(android.immersiveCalls).toEqual([true]);
    expect(props.onImmersiveChange).toHaveBeenLastCalledWith(true);

    await waitUntil(() => target.querySelector('button[aria-label="返回"]') !== null);
    target.querySelector<HTMLButtonElement>('button[aria-label="返回"]')!.click();
    flushSync();

    expect(android.immersiveCalls).toEqual([true, false]);
    expect(props.onImmersiveChange).toHaveBeenLastCalledWith(false);
    expect(target.querySelector('[data-reader-overlay="true"]')).toBeNull();
    expect(target.querySelector('.m-reading')?.getAttribute('data-reader-open')).toBe('false');

    // Re-enter the reader and unmount while still reading: cleanup must also exit immersive mode.
    target.querySelector<HTMLButtonElement>('[data-article-id="cached-1"]')!.click();
    flushSync();
    expect(android.immersiveCalls).toEqual([true, false, true]);
    unmount(mounted!);
    mounted = null;
    expect(android.immersiveCalls).toEqual([true, false, true, false]);
    expect(props.onImmersiveChange).toHaveBeenLastCalledWith(false);
  });
});
