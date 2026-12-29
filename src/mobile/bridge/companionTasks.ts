/**
 * 移动端 → 电脑端委托：把手机无法完成的文本生成类 / 本地指令类请求交给已配对电脑执行，
 * 轮询任务进度并把结果反馈回移动端 Ice 对话。仅携带自然语言任务与结果，不开放电脑端工作区接口。
 */

import type { CompanionClientConfig, CompanionTask, CompanionTaskKind } from '../../lib';

export const COMPANION_TASKS_PATH = '/api/v1/companion/tasks';
export const COMPANION_TASK_POLL_MS = 1200;
export const COMPANION_TASK_TIMEOUT_MS = 180_000;

export interface DesktopDelegationDecision {
  delegate: boolean;
  kind: CompanionTaskKind | 'none';
  reason: string;
}

const EXPLICIT_DESKTOP_RE =
  /(?:交给|交由|转给|发给|让|由).{0,8}(?:电脑端?|桌面端?|PC).{0,10}(?:处理|执行|完成|做|生成|整理|导出|打开)|(?:在|用)(?:电脑端?|桌面端?|PC).{0,8}(?:处理|执行|生成|整理|导出|打开|保存)/i;

const QUESTION_GUARD_RE = /^(?:怎么|如何|为什么|什么是|请问|能不能|可不可以|是否|解释一下|讲讲|介绍一下)/;

const TEXT_GENERATION_RE =
  /(?:生成|写|撰写|起草|整理成|做成|制作|导出|排版|润色|总结成).{0,16}(?:文档|讲义|报告|论文|笔记|总结|复习资料|大纲|提纲|教案|试卷|习题|PPT|课件|Word|PDF|Markdown|md|周报|计划书|读书笔记)|(?:文档|讲义|报告|论文|Word|PDF|PPT|Markdown).{0,12}(?:生成|导出|排版|转换|转成|整理|保存)|写(?:一|1)?[篇份个]?.{0,12}(?:论文|报告|文章|长文|作文|文档|讲义|总结|读书笔记)|生成.{0,10}(?:一|1)?[篇份个]?.{0,10}(?:论文|报告|文章|长文|文档|讲义|总结|笔记|大纲|复习资料|PPT|试卷)|复习讲义|复习资料|(?:整理|汇总|总结)成.{0,8}(?:文档|讲义|笔记|表格|Word|PDF|PPT|Markdown)/i;

const LOCAL_ACTION_RE =
  /(?:整理|归档|清理|移动|复制|重命名|删除|压缩|解压|打开|读取|列出|查找|搜索|保存|新建|转换|导出|打印|下载|批量处理|一键)/;
const LOCAL_TARGET_RE =
  /(?:工作区|文件管理器|本地文件|文件夹|目录|电脑上的|桌面上的|本地资料|课件文件|原始文件|PDF|Word|docx|Markdown|图片)/i;

const LOCAL_INSTRUCTION_RE =
  /(?:电脑端?|桌面端?|本机|本地)(?:上|里|中)?的?.{0,10}(?:文件|文件夹|目录|工作区|资料|课件|软件|应用|浏览器)|(?:打开|启动|运行|操控|操作).{0,8}(?:电脑|桌面|浏览器|学习浏览器|软件|应用|程序)/;

const EXPORT_OR_SAVE_RE =
  /(?:导出|保存|转成|转换|打印|下载).{0,14}(?:PDF|Word|docx|Markdown|图片|文件|到电脑|本地|桌面)/i;

const TEXT_TARGET_RE = /(?:文档|讲义|报告|论文|笔记|复习资料|大纲|PPT|课件|Word|PDF|Markdown|周报|试卷|计划书)/i;

/**
 * Pure routing decision for mobile Ice: ordinary Q&A stays on the phone; document generation
 * and local desktop instructions are delegated when a capable companion is connected.
 */
export function shouldDelegateToDesktop(prompt: string): DesktopDelegationDecision {
  const text = String(prompt ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!text) return { delegate: false, kind: 'none', reason: '空消息' };
  if (EXPLICIT_DESKTOP_RE.test(text)) {
    const kind: CompanionTaskKind = TEXT_GENERATION_RE.test(text) ? 'text' : 'local';
    return { delegate: true, kind, reason: '明确要求由电脑端执行' };
  }
  if (QUESTION_GUARD_RE.test(text)) return { delegate: false, kind: 'none', reason: '普通提问' };
  if (TEXT_GENERATION_RE.test(text)) {
    return { delegate: true, kind: 'text', reason: '文本生成与文档导出类工作' };
  }
  if (LOCAL_INSTRUCTION_RE.test(text) || EXPORT_OR_SAVE_RE.test(text)) {
    return { delegate: true, kind: 'local', reason: '需要电脑端本地能力' };
  }
  if (LOCAL_ACTION_RE.test(text) && LOCAL_TARGET_RE.test(text)) {
    return { delegate: true, kind: 'local', reason: '需要操作本地文件或资料' };
  }
  if (/(?:批量|一键).{0,8}(?:处理|整理|转换|导出|重命名|下载)/.test(text)) {
    return { delegate: true, kind: 'local', reason: '需要电脑端批量处理' };
  }
  if (TEXT_TARGET_RE.test(text) && /(?:帮我|请).{0,12}(?:整理|制作|生成|导出|写)/.test(text)) {
    return { delegate: true, kind: 'text', reason: '需要电脑端生成文档' };
  }
  return { delegate: false, kind: 'none', reason: '移动端可直接回答' };
}

export interface CompanionTaskCreateInput {
  prompt: string;
  kind: CompanionTaskKind;
  title?: string;
  sessionId?: string;
  context?: { label?: string; detail?: string; articleId?: string; articleTitle?: string };
}

function baseUrl(config: CompanionClientConfig | null | undefined): string | null {
  if (!config?.deviceToken) return null;
  if (config.activeEndpoint?.url) return config.activeEndpoint.url.replace(/\/+$/, '');
  const endpoints = Array.isArray(config.endpoints) ? config.endpoints : [];
  const fallback = endpoints.find((endpoint) => Boolean(endpoint?.url));
  return fallback ? fallback.url.replace(/\/+$/, '') : null;
}

function authHeaders(config: CompanionClientConfig): Record<string, string> {
  return {
    Authorization: `Bearer ${config.deviceToken}`,
    'X-LO-Device-Id': config.deviceId
  };
}

function errorFromResponse(status: number, body: string): Error {
  let message = '';
  let code = '';
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string; code?: string } | string };
    if (typeof parsed?.error === 'string') message = parsed.error;
    else if (parsed?.error && typeof parsed.error === 'object') {
      message = parsed.error.message ?? '';
      code = parsed.error.code ?? '';
    }
  } catch {
    // plain text
  }
  if (!message) {
    if (status === 401 || status === 403) message = '电脑伴侣授权失效，请到「电脑伴侣与同步」重新配对。';
    else if (status === 429) message = '电脑端委托任务过多，请稍后再试。';
    else if (status === 503) message = '电脑端尚未开启局域网伴侣或 AI 未就绪。';
    else message = `电脑端委托请求失败（HTTP ${status}）`;
  }
  return Object.assign(new Error(message), { code: code || `HTTP_${status}`, status });
}

export function buildCompanionTaskCreateRequest(
  config: CompanionClientConfig | null | undefined,
  input: CompanionTaskCreateInput
): { url: string; init: RequestInit } | null {
  const base = baseUrl(config);
  if (!base || !config) return null;
  return {
    url: `${base}${COMPANION_TASKS_PATH}`,
    init: {
      method: 'POST',
      headers: {
        ...authHeaders(config),
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({
        prompt: input.prompt,
        kind: input.kind,
        ...(input.title ? { title: input.title } : {}),
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        ...(input.context ? { context: input.context } : {})
      })
    }
  };
}

export function buildCompanionTaskFetchRequest(
  config: CompanionClientConfig | null | undefined,
  id: string
): { url: string; init: RequestInit } | null {
  const base = baseUrl(config);
  if (!base || !config) return null;
  return {
    url: `${base}${COMPANION_TASKS_PATH}/${encodeURIComponent(id)}`,
    init: { method: 'GET', headers: { ...authHeaders(config), Accept: 'application/json' } }
  };
}

export function buildCompanionTaskCancelRequest(
  config: CompanionClientConfig | null | undefined,
  id: string
): { url: string; init: RequestInit } | null {
  const base = baseUrl(config);
  if (!base || !config) return null;
  return {
    url: `${base}${COMPANION_TASKS_PATH}/${encodeURIComponent(id)}/cancel`,
    init: { method: 'POST', headers: { ...authHeaders(config), Accept: 'application/json' } }
  };
}

async function parseTaskResponse(response: Response): Promise<CompanionTask> {
  const text = await response.text().catch(() => '');
  if (!response.ok) throw errorFromResponse(response.status, text);
  try {
    const data = JSON.parse(text) as CompanionTask;
    if (!data || typeof data.id !== 'string' || typeof data.status !== 'string') {
      throw new Error('电脑端返回了无效的委托任务');
    }
    return data;
  } catch (error) {
    if (error instanceof Error && error.message === '电脑端返回了无效的委托任务') throw error;
    throw new Error('电脑端返回了无效的委托任务');
  }
}

export async function createCompanionTask(
  config: CompanionClientConfig | null | undefined,
  input: CompanionTaskCreateInput,
  fetchImpl?: typeof fetch,
  signal?: AbortSignal
): Promise<CompanionTask> {
  const request = buildCompanionTaskCreateRequest(config, input);
  if (!request) throw new Error('电脑伴侣尚未配对或缺少可用连接地址。');
  const doFetch = fetchImpl ?? (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : undefined);
  if (!doFetch) throw new Error('当前环境不支持网络请求');
  let response: Response;
  try {
    response = await doFetch(request.url, { ...request.init, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('无法连接电脑伴侣，请确认同一局域网或 USB 转发已建立。');
  }
  return parseTaskResponse(response);
}

export async function fetchCompanionTask(
  config: CompanionClientConfig | null | undefined,
  id: string,
  fetchImpl?: typeof fetch,
  signal?: AbortSignal
): Promise<CompanionTask> {
  const request = buildCompanionTaskFetchRequest(config, id);
  if (!request) throw new Error('电脑伴侣尚未配对或缺少可用连接地址。');
  const doFetch = fetchImpl ?? (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : undefined);
  if (!doFetch) throw new Error('当前环境不支持网络请求');
  let response: Response;
  try {
    response = await doFetch(request.url, { ...request.init, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('无法连接电脑伴侣，请确认同一局域网或 USB 转发已建立。');
  }
  return parseTaskResponse(response);
}

export async function cancelCompanionTask(
  config: CompanionClientConfig | null | undefined,
  id: string,
  fetchImpl?: typeof fetch
): Promise<CompanionTask | null> {
  const request = buildCompanionTaskCancelRequest(config, id);
  if (!request) return null;
  const doFetch = fetchImpl ?? (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : undefined);
  if (!doFetch) return null;
  try {
    const response = await doFetch(request.url, request.init);
    if (!response.ok) return null;
    return await parseTaskResponse(response);
  } catch {
    return null;
  }
}

function abortError(): Error {
  const error = new Error('已停止生成');
  error.name = 'AbortError';
  return Object.assign(error, { code: 'aborted' });
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface WaitForCompanionTaskOptions {
  onUpdate?: (task: CompanionTask) => void;
  signal?: AbortSignal;
  pollMs?: number;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Polls a delegated task until it reaches a terminal state. Network hiccups retry a few times
 * before surfacing a connection error so a brief Wi-Fi handoff does not lose the task.
 */
export async function waitForCompanionTask(
  config: CompanionClientConfig | null | undefined,
  id: string,
  opts: WaitForCompanionTaskOptions = {}
): Promise<CompanionTask> {
  const pollMs = Math.max(50, opts.pollMs ?? COMPANION_TASK_POLL_MS);
  const timeoutMs = Math.max(pollMs, opts.timeoutMs ?? COMPANION_TASK_TIMEOUT_MS);
  const started = Date.now();
  let transientErrors = 0;
  let last: CompanionTask | null = null;
  for (;;) {
    if (opts.signal?.aborted) throw abortError();
    try {
      const task = await fetchCompanionTask(config, id, opts.fetchImpl, opts.signal);
      transientErrors = 0;
      last = task;
      opts.onUpdate?.(task);
      if (task.status === 'done' || task.status === 'error' || task.status === 'cancelled') {
        return task;
      }
    } catch (error) {
      if (opts.signal?.aborted) throw abortError();
      const code = error && typeof error === 'object' ? (error as { code?: string }).code : undefined;
      if (code === 'aborted' || (error instanceof Error && error.name === 'AbortError')) throw error;
      transientErrors += 1;
      if (transientErrors >= 5) throw error;
    }
    if (Date.now() - started >= timeoutMs) {
      if (last) return last;
      throw new Error('等待电脑端处理超时，请确认电脑端 Learning OS 已打开。');
    }
    await wait(pollMs, opts.signal);
  }
}
