import { isDesktopShell } from '../desktop-env';

export type StudyBrowserTarget = { spaceId: string; planId?: string };
export type StudyBrowserPage = {
  sessionId: string;
  pageId: string;
  title: string;
  source: string;
  domain: string;
  canBack: boolean;
  canForward: boolean;
  links: { handle: string; label: string; kind: 'page' | 'pdf' | 'txt' }[];
  paragraphs: { handle: string; text: string }[];
};
export type StudyBrowserAction = { kind: 'open'; handle: string } | { kind: 'back' | 'forward' };
export type StudyBrowserSelection = { handle: string; text: string; source: string };
export type StudyBrowserProposal = StudyBrowserTarget & {
  handle: string;
  source: string;
  name: string;
  size: number | null;
  kind: 'pdf' | 'txt';
};
export type StudyBrowserReceipt = {
  status: 'downloaded' | 'imported' | 'partial';
  handle: string;
  articleId?: string;
  message: string;
};

const messages = {
  unsupported: '此版本无法读取网页，请手动下载 PDF 或文本后从本地导入。',
  denied: '超出本次授权。仅支持同站公开 HTTPS 网页，请去掉查询参数。',
  expired: '页面或操作已过期，请重新打开。',
  cancelled: '已停止浏览。',
  busy: '上一项操作还在进行。',
  network: '读取失败，请检查网络或手动下载后导入。',
  format: '内容格式不符、为空或过大。支持 UTF-8 网页和文本（2 MB 内）、PDF（24 MB 内）。',
  target: '课程或考试范围已变化，请重新选择。',
  storage: '文件已下载，但未能保存到资料库。请检查存储空间后重试导入。'
};
type Code = keyof typeof messages;
export class StudyBrowserError extends Error {
  constructor(readonly code: Code) {
    super(messages[code]);
  }
}
function fail(code: Code): never {
  throw new StudyBrowserError(code);
}

type Pending = { proposal: StudyBrowserProposal; file?: File; receipt?: StudyBrowserReceipt };
type Session = {
  id: string;
  task: string;
  page?: StudyBrowserPage;
  pending?: Pending;
  until: number;
  timer?: ReturnType<typeof setTimeout>;
  busy: boolean;
};
let active: Session | undefined;
const listeners = new Set<(page: StudyBrowserPage | null) => void>();
function notify() {
  for (const cb of listeners) {
    try {
      cb(active?.page ? structuredClone(active.page) : null);
    } catch {
      /* isolate observers */
    }
  }
}

async function call<T>(session: string, request: Record<string, unknown>): Promise<T> {
  if (!isDesktopShell()) fail('unsupported');
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    if (session && request.op !== 'stop' && active?.id !== session) fail('cancelled');
    const raw = await invoke<string>('study_browser_call', { session, request });
    const value = JSON.parse(raw);
    if (value.error) throw value.error;
    return value.result;
  } catch (e) {
    if (e instanceof StudyBrowserError) throw e;
    fail(typeof e === 'string' && Object.hasOwn(messages, e) ? (e as Code) : 'network');
  }
}
function stop() {
  const s = active;
  if (!s) return;
  active = undefined;
  clearTimeout(s.timer);
  void call(s.id, { op: 'stop' }).catch(() => {});
  notify();
}
function live(s: Session) {
  if (active !== s) fail('cancelled');
  if (Date.now() >= s.until) {
    stop();
    fail('expired');
  }
}
function get(pageId: string): Session & { page: StudyBrowserPage } {
  const s = active;
  if (!s?.page || !pageId || s.page.pageId !== pageId) fail('expired');
  live(s);
  return s as Session & { page: StudyBrowserPage };
}
function renew(s: Session) {
  clearTimeout(s.timer);
  s.until = Date.now() + 240000;
  s.timer = setTimeout(() => {
    if (s === active) stop();
  }, 240000);
}
async function run<T>(s: Session, signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> {
  live(s);
  if (s.busy) fail('busy');
  if (signal?.aborted) {
    stop();
    fail('cancelled');
  }
  s.busy = true;
  const abort = () => {
    if (s === active) stop();
  };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const value = await work();
    live(s);
    return value;
  } catch (error) {
    live(s);
    if (error instanceof StudyBrowserError && error.code === 'expired') stop();
    throw error;
  } finally {
    signal?.removeEventListener('abort', abort);
    s.busy = false;
  }
}
async function load(s: Session, request: Record<string, unknown>) {
  const next = await call<StudyBrowserPage>(s.id, request);
  live(s);
  s.page = { ...next, sessionId: s.id };
  s.pending = undefined;
  renew(s);
  notify();
  return structuredClone(s.page);
}
function pending(handle: string) {
  const s = get(active?.page?.pageId ?? '');
  const p = s.pending;
  if (!p || p.proposal.handle !== handle) fail('expired');
  return { s, p };
}

// Order the short process-start commands. Fetches never wait behind an older fetch.
let starting: Promise<unknown> = Promise.resolve();
export const studyBrowser = {
  async capability() {
    try {
      await call('', { op: 'probe' });
      return { available: true, message: '仅阅读同站公开 HTTPS 静态网页，不加载脚本和图片。' };
    } catch {
      return { available: false, message: messages.unsupported };
    }
  },
  async start(url: string, taskId: string, signal?: AbortSignal) {
    if (!isDesktopShell()) fail('unsupported');
    if (!taskId.trim() || !url.trim()) fail('denied');
    stop();
    const s: Session = { id: crypto.randomUUID(), task: taskId, busy: false, until: 0 };
    active = s;
    renew(s);
    try {
      return await run(s, signal, async () => {
        const begin = starting.then(() => call(s.id, { op: 'begin' }));
        starting = begin.catch(() => {});
        await begin;
        live(s);
        return load(s, { op: 'start', url: url.trim() });
      });
    } catch (e) {
      if (active === s) stop();
      throw e;
    }
  },
  stop,
  current(taskId: string) {
    if (active && Date.now() >= active.until) stop();
    return active?.task === taskId && active?.page ? structuredClone(active.page) : null;
  },
  subscribe(listener: (page: StudyBrowserPage | null) => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  async navigate(pageId: string, action: StudyBrowserAction, signal?: AbortSignal) {
    const s = get(pageId);
    if (action.kind === 'open') {
      if (!s.page.links.some((l) => l.kind === 'page' && l.handle === action.handle)) fail('denied');
    } else if (action.kind === 'back' ? !s.page.canBack : action.kind !== 'forward' || !s.page.canForward)
      fail('denied');
    return run(s, signal, () =>
      load(s, { op: action.kind, pageId, handle: action.kind === 'open' ? action.handle : undefined })
    );
  },
  find(pageId: string, query: string) {
    const s = get(pageId);
    if (s.busy) fail('busy');
    const key = query.trim().toLowerCase();
    if (!key || key.length > 200) fail('denied');
    return s.page.paragraphs.filter((p) => p.text.toLowerCase().includes(key)).map((p) => p.handle);
  },
  select(pageId: string, handle: string, start = 0, end?: number): StudyBrowserSelection {
    const s = get(pageId);
    if (s.busy) fail('busy');
    const part = s.page.paragraphs.find((p) => p.handle === handle);
    if (!part) fail('expired');
    end ??= part.text.length;
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end <= start ||
      end > part.text.length
    )
      fail('denied');
    return { handle, text: part.text.slice(start, end), source: s.page.source };
  },
  async propose(pageId: string, linkHandle: string, target: StudyBrowserTarget, signal?: AbortSignal) {
    const s = get(pageId);
    if (!s.page.links.some((l) => l.kind !== 'page' && l.handle === linkHandle)) fail('denied');
    const { spaceId, planId } = target;
    if (!spaceId || (planId !== undefined && !planId)) fail('target');
    return run(s, signal, async () => {
      s.pending = undefined;
      const result = await call<StudyBrowserProposal>(s.id, { op: 'propose', pageId, handle: linkHandle });
      live(s);
      const proposal = { ...result, spaceId, planId };
      s.pending = { proposal };
      return { ...proposal };
    });
  },
  reject(handle: string) {
    const { s } = pending(handle);
    if (s.busy) stop();
    else s.pending = undefined;
  },
  async download(handle: string, signal?: AbortSignal): Promise<StudyBrowserReceipt> {
    const { s, p } = pending(handle);
    return run(s, signal, async () => {
      if (!p.file) {
        const encoded = await call<string>(s.id, { op: 'download', pageId: s.page.pageId, handle });
        live(s);
        const binary = atob(encoded);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        p.file = new File([bytes], p.proposal.name, {
          type: p.proposal.kind === 'pdf' ? 'application/pdf' : 'text/plain'
        });
      }
      return p.receipt
        ? { ...p.receipt }
        : { handle, status: 'downloaded' as const, message: '已下载到内存，待确认导入。' };
    });
  },
  async importDownloaded(handle: string, signal?: AbortSignal): Promise<StudyBrowserReceipt> {
    const { s, p } = pending(handle);
    const file = p.file;
    if (!file) fail('denied');
    return run(s, signal, async () => {
      if (!p.receipt) {
        const { save } = await import('./save');
        live(s);
        try {
          p.receipt = await save(file, p.proposal, () => live(s));
        } catch (error) {
          if (error instanceof StudyBrowserError) throw error;
          fail('storage');
        }
      }
      return { ...p.receipt };
    });
  }
};
if (typeof window !== 'undefined') window.addEventListener('pagehide', stop);
