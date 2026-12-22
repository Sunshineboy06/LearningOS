export interface BrowserBridgeTarget {
  spaceId: string;
  planId?: string;
}

export interface BrowserBridgeLink {
  handle: string;
  label: string;
  kind: 'page' | 'pdf' | 'txt';
}

export interface BrowserBridgeParagraph {
  handle: string;
  text: string;
}

export interface BrowserBridgePage {
  sessionId: string;
  pageId: string;
  title: string;
  source: string;
  domain: string;
  canBack: boolean;
  canForward: boolean;
  links: BrowserBridgeLink[];
  paragraphs: BrowserBridgeParagraph[];
}

export type BrowserBridgeAction = { kind: 'open'; handle: string } | { kind: 'back' | 'forward' };

export interface BrowserBridgeSelection {
  handle: string;
  text: string;
  source: string;
}

/**
 * Narrow structural contract matching BROWSER-HANDOFF.md.
 * Model tools are STRICTLY prohibited from calling start/propose/download/importDownloaded/reject.
 */
export interface StudyBrowserReadOnlyBridge {
  capability(): Promise<{ available: boolean; message: string }>;
  current(taskId: string): BrowserBridgePage | null;
  navigate(pageId: string, action: BrowserBridgeAction, signal?: AbortSignal): Promise<BrowserBridgePage>;
  find(pageId: string, query: string): string[];
  select(pageId: string, handle: string, start?: number, end?: number): BrowserBridgeSelection;
}

let testBridgeOverride: StudyBrowserReadOnlyBridge | null | undefined;
let cachedBridge: StudyBrowserReadOnlyBridge | null | undefined;

export interface ApprovedExcerpt {
  pageId: string;
  handle: string;
  domain: string;
  source: string;
  text: string;
  start: number;
  end: number;
}

type ExcerptPreviewRecord = ApprovedExcerpt & { taskId: string; capturedAt: number };

// A webpage excerpt is only eligible for confirmation when the user has just seen the
// exact same page, paragraph range and text in the local preview.
const EXCERPT_PREVIEW_TTL_MS = 10 * 60 * 1000;
const excerptPreviews = new Map<string, ExcerptPreviewRecord>();

function excerptPreviewKey(taskId: string, pageId: string, handle: string): string {
  return `${taskId}\u0000${pageId}\u0000${handle}`;
}

export function resetApprovedExcerptPreviews(): void {
  excerptPreviews.clear();
}

export function recordApprovedExcerptPreview(taskId: string, excerpt: ApprovedExcerpt): void {
  const now = Date.now();
  for (const [key, record] of excerptPreviews) {
    if (now - record.capturedAt > EXCERPT_PREVIEW_TTL_MS) excerptPreviews.delete(key);
  }
  excerptPreviews.set(excerptPreviewKey(taskId, excerpt.pageId, excerpt.handle), {
    ...excerpt,
    taskId,
    capturedAt: now
  });
}

export function assertApprovedExcerptPreview(taskId: string, excerpt: ApprovedExcerpt): void {
  const key = excerptPreviewKey(taskId, excerpt.pageId, excerpt.handle);
  const preview = excerptPreviews.get(key);
  if (!preview || Date.now() - preview.capturedAt > EXCERPT_PREVIEW_TTL_MS) {
    if (preview) excerptPreviews.delete(key);
    throw new Error('这段网页摘录还没有在本地预览过或预览已过期，宿主已拒绝保存或转交；请先预览后由用户确认。');
  }
  if (
    preview.start !== excerpt.start ||
    preview.end !== excerpt.end ||
    preview.text !== excerpt.text ||
    preview.source !== excerpt.source ||
    preview.domain !== excerpt.domain
  ) {
    throw new Error('准备保存的网页摘录与用户刚才确认预览的范围或内容不一致，宿主已拒绝；请重新预览后再确认。');
  }
}

/** Test-only injection point for isolated unit testing before Codex lands src/lib/study-browser. */
export function setStudyBrowserBridgeForTest(bridge: StudyBrowserReadOnlyBridge | null): void {
  testBridgeOverride = bridge;
  excerptPreviews.clear();
}

export function resetStudyBrowserBridgeCache(): void {
  cachedBridge = undefined;
  excerptPreviews.clear();
}

async function loadStudyBrowserBridge(): Promise<StudyBrowserReadOnlyBridge | null> {
  if (testBridgeOverride !== undefined) return testBridgeOverride;
  if (cachedBridge !== undefined) return cachedBridge;
  try {
    // Literal dynamic import so Vite bundles/resolves the module cleanly while keeping it lazy.
    const mod = await import('../study-browser');
    const sb = mod?.studyBrowser;
    if (
      sb &&
      typeof sb.capability === 'function' &&
      typeof sb.current === 'function' &&
      typeof sb.navigate === 'function' &&
      typeof sb.find === 'function' &&
      typeof sb.select === 'function'
    ) {
      cachedBridge = sb;
      return cachedBridge;
    }
  } catch {
    // Browser bridge module unavailable in this runtime.
  }
  cachedBridge = null;
  return null;
}

/** Strips query strings, fragments, and embedded credentials from web URLs before showing or sending to a model. */
export function sanitizeWebSource(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return '';
  }
}

export async function probeBrowserCapability(): Promise<{ available: boolean; message: string }> {
  const bridge = await loadStudyBrowserBridge();
  if (!bridge) {
    return {
      available: false,
      message: '当前环境不支持内置受控浏览器，请手动下载后通过本地导入使用。'
    };
  }
  try {
    const cap = await bridge.capability();
    return {
      available: Boolean(cap?.available),
      message: typeof cap?.message === 'string' && cap.message.trim()
        ? cap.message.trim()
        : (cap?.available ? '内置受控浏览器可用' : '当前环境不支持内置受控浏览器，请手动下载后通过本地导入使用。')
    };
  } catch {
    return {
      available: false,
      message: '未能探测受控浏览器能力，请手动下载后通过本地导入使用。'
    };
  }
}

function summarizePageMetadata(page: BrowserBridgePage) {
  return {
    pageId: page.pageId,
    title: page.title.slice(0, 120),
    domain: page.domain,
    source: sanitizeWebSource(page.source),
    canBack: page.canBack,
    canForward: page.canForward,
    links: page.links
      .filter((l) => l.kind === 'page')
      .slice(0, 24)
      .map((l) => ({ handle: l.handle, label: l.label.slice(0, 80), kind: l.kind })),
    fileLinksCount: page.links.filter((l) => l.kind !== 'page').length,
    paragraphCount: page.paragraphs.length,
    paragraphHandles: page.paragraphs.slice(0, 40).map((p) => p.handle)
  };
}

function getApprovedPageOrThrow(
  bridge: StudyBrowserReadOnlyBridge,
  taskId: string,
  expectedPageId?: string,
  requirePageId = false
): BrowserBridgePage {
  const page = bridge.current(taskId);
  if (!page) {
    throw new Error('尚未批准或已关闭本任务的受控浏览会话，请先由用户打开并批准目标站点。');
  }
  if (requirePageId && (!expectedPageId || !expectedPageId.trim())) {
    throw new Error('缺少有效的页面句柄 pageId，请先查看当前页。');
  }
  if (expectedPageId !== undefined && page.pageId !== expectedPageId) {
    throw new Error('网页已切换、重定向或授权已失效，旧页面句柄不可再用，请重新查看当前页。');
  }
  return page;
}

export async function inspectApprovedPage(taskId: string) {
  const bridge = await loadStudyBrowserBridge();
  if (!bridge) throw new Error('当前环境不支持内置受控浏览器，请手动下载后通过本地导入使用。');
  const page = getApprovedPageOrThrow(bridge, taskId);
  return summarizePageMetadata(page);
}

export async function navigateApprovedPage(
  taskId: string,
  pageId: string,
  action: BrowserBridgeAction,
  signal?: AbortSignal
) {
  const bridge = await loadStudyBrowserBridge();
  if (!bridge) throw new Error('当前环境不支持内置受控浏览器，请手动下载后通过本地导入使用。');
  const page = getApprovedPageOrThrow(bridge, taskId, pageId, true);
  if (action.kind === 'open') {
    const link = page.links.find((l) => l.handle === action.handle);
    if (!link) {
      throw new Error('链接句柄无效或已过期，宿主已拒绝导航。');
    }
    if (link.kind !== 'page') {
      throw new Error('文件下载链接只能由用户在界面上主动确认下载，模型不能自动打开或下载。');
    }
  }
  const nextPage = await bridge.navigate(page.pageId, action, signal);
  return summarizePageMetadata(nextPage);
}

export async function findInApprovedPage(taskId: string, pageId: string, query: string) {
  const bridge = await loadStudyBrowserBridge();
  if (!bridge) throw new Error('当前环境不支持内置受控浏览器，请手动下载后通过本地导入使用。');
  const page = getApprovedPageOrThrow(bridge, taskId, pageId, true);
  const handles = bridge.find(page.pageId, query);
  // Raw paragraph previews are intentionally excluded so unapproved webpage text never reaches the model.
  return {
    pageId: page.pageId,
    domain: page.domain,
    source: sanitizeWebSource(page.source),
    query,
    matchedHandles: handles.slice(0, 20),
    matchCount: handles.length
  };
}

export async function selectApprovedExcerpt(
  taskId: string,
  pageId: string,
  handle: string,
  start?: number,
  end?: number
): Promise<ApprovedExcerpt> {
  const bridge = await loadStudyBrowserBridge();
  if (!bridge) throw new Error('当前环境不支持内置受控浏览器，请手动下载后通过本地导入使用。');
  const page = getApprovedPageOrThrow(bridge, taskId, pageId, true);
  const paragraph = page.paragraphs.find((p) => p.handle === handle);
  if (!paragraph) {
    throw new Error('段落句柄无效或已过期，宿主已拒绝摘录。');
  }
  const sel = bridge.select(page.pageId, handle, start, end);
  const cleanText = sel.text.trim();
  if (!cleanText) {
    throw new Error('所选网页摘录为空。');
  }
  return {
    pageId: page.pageId,
    handle: sel.handle,
    domain: page.domain,
    source: sanitizeWebSource(sel.source || page.source),
    text: cleanText.slice(0, 4000),
    start: start ?? 0,
    end: end ?? paragraph.text.length
  };
}
