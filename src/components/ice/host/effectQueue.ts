// Serial UI effect executor for Ice (Z2).
//
// Every IceUiEffect goes through one queue: navigate -> wait for the page to become ready ->
// verify the real route/context -> return an honest receipt (or a failure). DOM actions only
// accept semantic action names declared by the current page; nothing here accepts URLs or CSS
// selectors from the model. request_authorization waits for a real click on the confirmation
// card and never assumes approval.

import type { IcePageContext, IceUiEffect, IceUiReceipt } from '../../../lib';
import type {
  IceActionOutcome,
  IceAuthorizationDecision,
  IceAuthorizationRequest,
  IceDomEffectType
} from './types';

export type IceNavTarget =
  | 'today'
  | 'courses'
  | 'space'
  | 'lesson'
  | 'article'
  | 'exams'
  | 'exam'
  | 'review'
  | 'words'
  | 'footprints'
  | 'english_coach'
  | 'settings'
  | 'search'
  | 'import'
  | 'reading'
  | 'notifications'
  | 'ice_appearance'
  | 'convert'
  | 'privacy';

export const ICE_NAV_TARGETS: readonly IceNavTarget[] = [
  'today',
  'courses',
  'space',
  'lesson',
  'article',
  'exams',
  'exam',
  'review',
  'words',
  'footprints',
  'english_coach',
  'settings',
  'search',
  'import',
  'reading',
  'notifications',
  'ice_appearance',
  'convert',
  'privacy'
];

export const ICE_SETTINGS_SECTIONS = [
  'ai',
  'account',
  'backup',
  'trash',
  'reading',
  'bookmarklet',
  'local',
  'appearance',
  'about',
  'skin',
  'theme',
  'zoom',
  'voice',
  'companion',
  'local-models',
  'model-tiers',
  'providers',
  'budget',
  'update'
] as const;

export const ICE_READING_SECTIONS = ['daily', 'shelf', 'discover', 'import'] as const;
export const ICE_NOTIFICATION_TABS = ['alerts', 'tasks'] as const;

const NAV_ALLOWED_PARAMS: Record<IceNavTarget, readonly string[]> = {
  today: [],
  courses: [],
  space: ['spaceId'],
  lesson: ['lessonId'],
  article: ['articleId'],
  exams: [],
  exam: ['examPlanId'],
  review: [],
  words: [],
  footprints: [],
  english_coach: ['sessionId'],
  settings: ['section'],
  search: ['query'],
  import: [],
  reading: ['section'],
  notifications: ['tab'],
  ice_appearance: [],
  convert: [],
  privacy: []
};

const NAV_REQUIRED_PARAMS: Partial<Record<IceNavTarget, readonly string[]>> = {
  space: ['spaceId'],
  lesson: ['lessonId'],
  article: ['articleId'],
  exam: ['examPlanId'],
  settings: ['section']
};

const IDENTIFIER = /^[\p{L}\p{N}_.-]{1,160}$/u;

export interface ResolvedIceNavigation {
  target: IceNavTarget;
  hashPath: string;
  params: Record<string, string>;
  expectedPage: IcePageContext['page'];
  ids: Partial<Record<'spaceId' | 'lessonId' | 'articleId' | 'examPlanId', string>>;
}

export type IceNavigateResolution =
  | { ok: true; nav: ResolvedIceNavigation }
  | { ok: false; message: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function readStringParams(raw: unknown): { ok: true; params: Record<string, string> } | { ok: false; message: string } {
  if (raw === undefined || raw === null) return { ok: true, params: {} };
  if (!isPlainObject(raw)) return { ok: false, message: '参数格式无效' };
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'string') return { ok: false, message: `参数 ${key} 必须是文本` };
    params[key] = value.trim();
  }
  return { ok: true, params };
}

/** Resolve an Ice navigate effect to one semantic app hash (never an arbitrary URL). */
export function resolveIceNavigate(
  effect: Pick<IceUiEffect, 'type' | 'target' | 'params'>
): IceNavigateResolution {
  if (effect.type !== 'navigate') return { ok: false, message: '不是页面跳转动作' };
  const rawTarget = typeof effect.target === 'string' ? effect.target.trim() : '';
  if (!ICE_NAV_TARGETS.includes(rawTarget as IceNavTarget)) {
    return { ok: false, message: '不支持的页面目标' };
  }
  const target = rawTarget as IceNavTarget;
  const parsed = readStringParams(effect.params);
  if (!parsed.ok) return parsed;
  const params = parsed.params;

  const allowed = NAV_ALLOWED_PARAMS[target];
  for (const key of Object.keys(params)) {
    if (!allowed.includes(key)) return { ok: false, message: `不支持的参数：${key}` };
  }
  for (const required of NAV_REQUIRED_PARAMS[target] ?? []) {
    if (!params[required]) return { ok: false, message: `缺少参数：${required}` };
  }

  const identifierKeys =
    target === 'space'
      ? ['spaceId']
      : target === 'lesson'
        ? ['lessonId']
        : target === 'article'
          ? ['articleId']
          : target === 'exam'
            ? ['examPlanId']
            : target === 'english_coach'
              ? ['sessionId']
              : [];
  for (const key of identifierKeys) {
    const value = params[key];
    if (value === undefined) continue;
    if (!IDENTIFIER.test(value) || value === '.' || value === '..') {
      return { ok: false, message: `参数无效：${key}` };
    }
  }

  const ids: ResolvedIceNavigation['ids'] = {};
  switch (target) {
    case 'today':
      return {
        ok: true,
        nav: { target, hashPath: '/', params, expectedPage: 'today', ids }
      };
    case 'courses':
      return {
        ok: true,
        nav: { target, hashPath: '/spaces', params, expectedPage: 'courses', ids }
      };
    case 'space': {
      const spaceId = params.spaceId;
      ids.spaceId = spaceId;
      return {
        ok: true,
        nav: {
          target,
          hashPath: `/spaces/${encodeURIComponent(spaceId)}`,
          params,
          expectedPage: 'space',
          ids
        }
      };
    }
    case 'lesson': {
      const lessonId = params.lessonId;
      ids.lessonId = lessonId;
      return {
        ok: true,
        nav: {
          target,
          hashPath: `/lessons/${encodeURIComponent(lessonId)}`,
          params,
          expectedPage: 'lesson',
          ids
        }
      };
    }
    case 'article': {
      const articleId = params.articleId;
      ids.articleId = articleId;
      return {
        ok: true,
        nav: {
          target,
          hashPath: `/read/${encodeURIComponent(articleId)}`,
          params,
          expectedPage: 'reader',
          ids
        }
      };
    }
    case 'exams':
      return {
        ok: true,
        nav: { target, hashPath: '/exam', params, expectedPage: 'exam', ids }
      };
    case 'exam': {
      const examPlanId = params.examPlanId;
      ids.examPlanId = examPlanId;
      return {
        ok: true,
        nav: {
          target,
          hashPath: `/exam/${encodeURIComponent(examPlanId)}`,
          params,
          expectedPage: 'exam',
          ids
        }
      };
    }
    case 'review':
      return { ok: true, nav: { target, hashPath: '/review', params, expectedPage: 'review', ids } };
    case 'words':
      return { ok: true, nav: { target, hashPath: '/words', params, expectedPage: 'words', ids } };
    case 'footprints':
      return {
        ok: true,
        nav: { target, hashPath: '/footprints', params, expectedPage: 'footprints', ids }
      };
    case 'english_coach':
      return {
        ok: true,
        nav: { target, hashPath: '/english', params, expectedPage: 'coach', ids }
      };
    case 'settings': {
      const section = params.section;
      if (!(ICE_SETTINGS_SECTIONS as readonly string[]).includes(section)) {
        return { ok: false, message: '设置分区无效' };
      }
      return {
        ok: true,
        nav: {
          target,
          hashPath: `/settings?tab=${encodeURIComponent(section)}`,
          params,
          expectedPage: 'settings',
          ids
        }
      };
    }
    case 'search': {
      const query = params.query?.trim() ?? '';
      if (query.length > 200 || /[\u0000-\u001f\u007f]/.test(query)) {
        return { ok: false, message: '搜索关键词无效' };
      }
      // Build the query with URLSearchParams, matching App's parseHash/routeToHash round trip
      // (space -> '+', consistent encoding for '+', '&', '%', etc.).
      const searchParams = new URLSearchParams();
      if (query) searchParams.set('q', query);
      const searchQuery = searchParams.toString();
      return {
        ok: true,
        nav: {
          target,
          hashPath: searchQuery ? `/search?${searchQuery}` : '/search',
          params,
          expectedPage: 'search',
          ids
        }
      };
    }
    case 'import':
      return { ok: true, nav: { target, hashPath: '/import', params, expectedPage: 'import', ids } };
    case 'reading': {
      const section = params.section;
      if (section !== undefined && !(ICE_READING_SECTIONS as readonly string[]).includes(section)) {
        return { ok: false, message: '阅读分区无效' };
      }
      return {
        ok: true,
        nav: {
          target,
          hashPath: section ? `/reading?tab=${encodeURIComponent(section)}` : '/reading',
          params,
          expectedPage: 'reading',
          ids
        }
      };
    }
    case 'notifications': {
      const tab = params.tab;
      if (tab !== undefined && !(ICE_NOTIFICATION_TABS as readonly string[]).includes(tab)) {
        return { ok: false, message: '消息提醒标签无效' };
      }
      return {
        ok: true,
        nav: {
          target,
          hashPath: tab === 'tasks' ? '/notifications?tab=tasks' : '/notifications',
          params,
          expectedPage: 'ice',
          ids
        }
      };
    }
    case 'ice_appearance':
      return {
        ok: true,
        nav: { target, hashPath: '/ice-appearance', params, expectedPage: 'ice', ids }
      };
    case 'convert':
      return {
        ok: true,
        nav: { target, hashPath: '/convert', params, expectedPage: 'import', ids }
      };
    case 'privacy':
      return {
        ok: true,
        nav: { target, hashPath: '/privacy', params, expectedPage: 'settings', ids }
      };
    default:
      return { ok: false, message: '不支持的页面目标' };
  }
}

export interface IceTargetVerification {
  ok: boolean;
  message?: string;
}

export interface IceEffectAdapter {
  /** Navigate and resolve once the route is committed and the view is ready (or after a timeout). */
  navigate: (
    hashPath: string,
    navigation?: ResolvedIceNavigation,
    signal?: AbortSignal
  ) => Promise<void> | void;
  /** Snapshot of the current page context (freshly computed). */
  getContext: () => IcePageContext;
  /** Whether the main view is actually rendered (not the loading placeholder). */
  isRouteVisible?: () => boolean;
  /**
   * Optional real-DOM verification after the route/context matches (e.g. reading tabs must
   * actually show the requested panel, not just report it in the route snapshot).
   */
  verifyTarget?: (
    navigation: ResolvedIceNavigation,
    context: IcePageContext
  ) => boolean | IceTargetVerification | Promise<boolean | IceTargetVerification>;
  /** Execute a declared semantic action. Must not accept arbitrary selectors. */
  perform: (
    type: IceDomEffectType,
    target: string,
    params: Record<string, unknown>,
    signal?: AbortSignal
  ) => IceActionOutcome | Promise<IceActionOutcome>;
  toast: (message: string) => boolean | void;
  requestAuthorization: (
    request: IceAuthorizationRequest,
    signal?: AbortSignal
  ) => Promise<IceAuthorizationDecision>;
}

const ABORTED = Symbol('ice-effect-aborted');
const TIMED_OUT = Symbol('ice-effect-timed-out');

/** Bounded waits so a hung adapter call can never lock the serial effect queue forever. */
export const ICE_EFFECT_TIMEOUTS = {
  navigate: 8000,
  verifyTarget: 5000,
  domEffect: 5000
} as const;

function raceAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T | typeof ABORTED> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.resolve(ABORTED);
  return new Promise<T | typeof ABORTED>((resolve, reject) => {
    const onAbort = () => {
      signal.removeEventListener('abort', onAbort);
      resolve(ABORTED);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}

function raceTimeout<T>(promise: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  if (!Number.isFinite(ms) || ms <= 0) return promise;
  return new Promise<T | typeof TIMED_OUT>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(TIMED_OUT);
    }, ms);
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback();
    };
    promise.then(
      (value) => finish(() => resolve(value)),
      (error) => finish(() => reject(error))
    );
  });
}

function splitRouteForCompare(raw: string): { path: string; params: URLSearchParams } {
  let value = typeof raw === 'string' ? raw.trim() : '';
  value = value.replace(/^#/, '');
  if (!value) value = '/';
  if (!value.startsWith('/')) value = `/${value}`;
  const queryIndex = value.indexOf('?');
  const rawPath = queryIndex >= 0 ? value.slice(0, queryIndex) : value;
  const rawQuery = queryIndex >= 0 ? value.slice(queryIndex + 1) : '';
  let path = rawPath.replace(/\/+$/, '') || '/';
  // Normalize legacy/aliased paths the same way App does when parsing a hash.
  if (path === '/library') path = '/reading';
  if (path === '/home' || path === '/today') path = '/';
  return { path, params: new URLSearchParams(rawQuery) };
}

/**
 * Canonical route key for comparing an expected navigation to the live page context.
 * Uses URLSearchParams on both sides so `%20`/`+`, Chinese characters, `+`, `&`, `?`, `=`, and
 * `%` in search queries compare by decoded value instead of raw encoding.
 */
function canonicalRouteKey(raw: string): string {
  const { path, params } = splitRouteForCompare(raw);
  const entries: Array<[string, string]> = [];
  for (const [key, rawValue] of params) {
    let value = rawValue.trim();
    if (!value) continue;
    if (key === 'tab' || key === 'mode') value = value.toLowerCase();
    // `/reading` and `/reading?tab=daily` address the same default section.
    if (path === '/reading' && key === 'tab' && value === 'daily') continue;
    if (path === '/notifications' && key === 'tab' && value === 'alerts') continue;
    if (path === '/search' && key === 'mode' && value === 'all') continue;
    entries.push([key, value]);
  }
  entries.sort(([aKey, aValue], [bKey, bValue]) =>
    aKey === bKey ? (aValue < bValue ? -1 : aValue > bValue ? 1 : 0) : aKey < bKey ? -1 : 1
  );
  const query = entries
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join('&');
  return query ? `${path}?${query}` : path;
}

function pageMatches(context: IcePageContext | null | undefined, nav: ResolvedIceNavigation): boolean {
  if (!context) return false;
  const expected = nav.expectedPage;
  if (context.page !== expected && !(expected === 'coach' && context.page === 'english')) return false;
  if (canonicalRouteKey(context.route) !== canonicalRouteKey(nav.hashPath)) return false;
  for (const key of ['spaceId', 'lessonId', 'articleId', 'examPlanId'] as const) {
    const expectedId = nav.ids[key];
    if (expectedId !== undefined && context[key] !== expectedId) return false;
  }
  return true;
}

async function runNavigate(
  effect: IceUiEffect,
  adapter: IceEffectAdapter,
  signal?: AbortSignal
): Promise<IceUiReceipt> {
  const resolution = resolveIceNavigate(effect);
  if (!resolution.ok) return { ok: false, message: resolution.message };
  const nav = resolution.nav;
  try {
    const result = await raceTimeout(
      raceAbort(
        Promise.resolve().then(() => adapter.navigate(nav.hashPath, nav, signal)),
        signal
      ),
      ICE_EFFECT_TIMEOUTS.navigate
    );
    if (result === ABORTED) return { ok: false, message: '已取消' };
    if (result === TIMED_OUT) return { ok: false, message: '页面打开超时，请稍后重试' };
  } catch (error) {
    if (signal?.aborted) return { ok: false, message: '已取消' };
    return {
      ok: false,
      message: error instanceof Error && error.message ? error.message : '页面打开失败'
    };
  }
  if (signal?.aborted) return { ok: false, message: '已取消' };
  const context = adapter.getContext();
  if (!pageMatches(context, nav)) {
    return { ok: false, message: '未到达目标页面', context };
  }
  if (adapter.verifyTarget) {
    let verification:
      | boolean
      | IceTargetVerification
      | typeof ABORTED
      | typeof TIMED_OUT;
    try {
      verification = await raceTimeout(
        raceAbort(
          Promise.resolve().then(() => adapter.verifyTarget!(nav, context)),
          signal
        ),
        ICE_EFFECT_TIMEOUTS.verifyTarget
      );
    } catch (error) {
      if (signal?.aborted) return { ok: false, message: '已取消' };
      return {
        ok: false,
        message: error instanceof Error && error.message ? error.message : '目标页面不可见',
        context,
        visible: false
      };
    }
    if (verification === ABORTED || signal?.aborted) return { ok: false, message: '已取消' };
    if (verification === TIMED_OUT) {
      return { ok: false, message: '目标页面验证超时', context, visible: false };
    }
    const ok = typeof verification === 'boolean' ? verification : verification?.ok === true;
    if (!ok) {
      const message =
        typeof verification === 'object' && verification?.message
          ? verification.message
          : '目标页面不可见';
      return { ok: false, message, context, visible: false };
    }
  }
  const visible = adapter.isRouteVisible ? adapter.isRouteVisible() : true;
  if (effect.waitFor === 'target_visible' && !visible) {
    return { ok: false, message: '目标页面不可见', context, visible: false };
  }
  return { ok: true, context, visible };
}

async function runDomEffect(
  effect: IceUiEffect,
  adapter: IceEffectAdapter,
  signal?: AbortSignal
): Promise<IceUiReceipt> {
  const type = effect.type as IceDomEffectType;
  const target = typeof effect.target === 'string' ? effect.target.trim() : '';
  if (!target) return { ok: false, message: '缺少目标' };
  const before = adapter.getContext();
  const declared = before.availablePageActions ?? [];
  if (!declared.includes(target)) {
    return { ok: false, message: '当前页面没有这个动作', context: before };
  }
  const params = isPlainObject(effect.params) ? effect.params : {};
  let outcome: IceActionOutcome;
  try {
    const result = await raceTimeout(
      raceAbort(
        Promise.resolve().then(() => adapter.perform(type, target, params, signal)),
        signal
      ),
      ICE_EFFECT_TIMEOUTS.domEffect
    );
    if (result === ABORTED) return { ok: false, message: '已取消' };
    if (result === TIMED_OUT) return { ok: false, message: '界面动作超时，请稍后重试', context: before };
    outcome = result;
  } catch (error) {
    if (signal?.aborted) return { ok: false, message: '已取消' };
    return {
      ok: false,
      message: error instanceof Error && error.message ? error.message : '未找到目标',
      context: before
    };
  }
  if (signal?.aborted) return { ok: false, message: '已取消' };
  if (!outcome || outcome.ok !== true) {
    return {
      ok: false,
      message: outcome?.message ?? '未找到目标',
      context: before,
      ...(outcome?.visible === false ? { visible: false } : {})
    };
  }
  const visible = outcome.visible !== false;
  if (effect.waitFor === 'target_visible' && !visible) {
    return { ok: false, message: '目标不可见', context: before, visible: false };
  }
  const context = adapter.getContext();
  return { ok: true, visible, ...(outcome.message ? { message: outcome.message } : {}), context };
}

function runToast(effect: IceUiEffect, adapter: IceEffectAdapter): IceUiReceipt {
  const params = isPlainObject(effect.params) ? effect.params : {};
  const raw = typeof params.message === 'string' ? params.message.trim() : '';
  if (!raw) return { ok: false, message: '提示内容为空' };
  const message = raw.length > 500 ? raw.slice(0, 500) : raw;
  let shown: boolean | void;
  try {
    shown = adapter.toast(message);
  } catch {
    return { ok: false, message: '提示未能显示' };
  }
  if (shown === false) return { ok: false, message: '提示未能显示' };
  return { ok: true, message, context: adapter.getContext() };
}

function safeParams(params: Record<string, unknown>): Record<string, unknown> {
  try {
    return JSON.parse(JSON.stringify(params)) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function runAuthorization(
  effect: IceUiEffect,
  adapter: IceEffectAdapter,
  signal?: AbortSignal
): Promise<IceUiReceipt> {
  const capability = typeof effect.target === 'string' ? effect.target.trim() : '';
  if (!capability) return { ok: false, message: '缺少授权对象' };
  const params = isPlainObject(effect.params) ? safeParams(effect.params) : {};
  const stepLabel = typeof effect.stepLabel === 'string' ? effect.stepLabel.trim() : '';
  const request: IceAuthorizationRequest = {
    capability,
    title: stepLabel || capability,
    ...(stepLabel ? { stepLabel } : {}),
    params
  };
  let decision: IceAuthorizationDecision | typeof ABORTED;
  try {
    decision = await raceAbort(
      Promise.resolve().then(() => adapter.requestAuthorization(request, signal)),
      signal
    );
  } catch {
    return { ok: false, message: '已拒绝' };
  }
  if (decision === ABORTED || signal?.aborted) return { ok: false, message: '已取消' };
  if (!decision || decision.approved !== true) {
    const message =
      decision && typeof decision.message === 'string' && decision.message.trim()
        ? decision.message
        : '已拒绝';
    return { ok: false, message };
  }
  const scope: 'once' | 'session' = decision.scope === 'session' ? 'session' : 'once';
  const choice =
    typeof decision.choice === 'string' && /^[a-z][a-z0-9_-]{0,23}$/.test(decision.choice)
      ? decision.choice
      : undefined;
  return {
    ok: true,
    approved: true,
    scope,
    ...(choice ? { choice } : {}),
    context: adapter.getContext()
  };
}

/** Execute one effect and return an honest receipt; never throws. */
export async function executeIceEffect(
  effect: IceUiEffect,
  adapter: IceEffectAdapter,
  signal?: AbortSignal
): Promise<IceUiReceipt> {
  try {
    if (!effect || typeof effect !== 'object' || typeof effect.type !== 'string') {
      return { ok: false, message: '无效的界面动作' };
    }
    if (signal?.aborted) return { ok: false, message: '已取消' };
    switch (effect.type) {
      case 'navigate':
        return await runNavigate(effect, adapter, signal);
      case 'focus':
      case 'highlight':
      case 'scroll':
      case 'open_panel':
      case 'fill':
        return await runDomEffect(effect, adapter, signal);
      case 'toast':
        return runToast(effect, adapter);
      case 'request_authorization':
        return await runAuthorization(effect, adapter, signal);
      default:
        return { ok: false, message: '不支持的界面动作' };
    }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error && error.message ? error.message : '界面操作失败'
    };
  }
}

export interface IceEffectQueueEvent {
  index: number;
  effect: IceUiEffect;
}

export interface IceEffectQueueEvents {
  onStart?: (event: IceEffectQueueEvent) => void;
  onFinish?: (event: IceEffectQueueEvent & { receipt: IceUiReceipt }) => void;
}

export interface IceEffectQueue {
  enqueue: (effect: IceUiEffect, signal?: AbortSignal) => Promise<IceUiReceipt>;
  pending: () => number;
  drain: () => Promise<void>;
}

/** One-at-a-time UI effect queue: each effect waits for the previous one and its page to settle. */
export function createIceEffectQueue(
  adapter: IceEffectAdapter,
  events: IceEffectQueueEvents = {}
): IceEffectQueue {
  let tail: Promise<unknown> = Promise.resolve();
  let pendingCount = 0;
  let sequence = 0;

  return {
    enqueue(effect, signal) {
      const index = ++sequence;
      pendingCount++;
      const run = tail
        .catch(() => undefined)
        .then(async () => {
          try {
            events.onStart?.({ index, effect });
          } catch {
            // Observer errors must not break the queue.
          }
          let receipt: IceUiReceipt;
          try {
            receipt = await executeIceEffect(effect, adapter, signal);
          } catch (error) {
            receipt = {
              ok: false,
              message: error instanceof Error && error.message ? error.message : '界面操作失败'
            };
          }
          try {
            events.onFinish?.({ index, effect, receipt });
          } catch {
            // Observer errors must not break the queue.
          }
          return receipt;
        })
        .finally(() => {
          pendingCount = Math.max(0, pendingCount - 1);
        });
      tail = run.catch(() => undefined);
      return run;
    },
    pending: () => pendingCount,
    async drain() {
      await tail.catch(() => undefined);
    }
  };
}
