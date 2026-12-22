// Semantic page actions for the root Ice host (Z2).
//
// Pages declare action names in IcePageContext.availablePageActions; Ice effects may only use
// those names. The host resolves each name through this registry — never a raw URL or CSS
// selector from the model. Only real UI interactions live here.

import { isElementVisible } from './pageContext';
import type { IceActionOutcome, IceDomEffectType, IcePageAction } from './types';

function reducedMotionIn(doc: Document | undefined): boolean {
  try {
    return Boolean(doc?.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

function isNativelyFocusable(el: HTMLElement): boolean {
  if (el.hasAttribute('tabindex')) return true;
  const tag = el.tagName;
  return (
    tag === 'BUTTON' ||
    tag === 'A' ||
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    tag === 'SUMMARY' ||
    el.isContentEditable
  );
}

/** True only when the document's real active element is the target itself or one of its descendants. */
function isActuallyFocused(el: Element, doc: Document | undefined): boolean {
  const active = (doc ?? el.ownerDocument)?.activeElement ?? null;
  if (!active) return false;
  return active === el || el.contains(active);
}

/** Default focus / scroll / highlight / open-panel behaviour on a resolved element. */
export function performElementEffect(
  type: IceDomEffectType,
  el: Element,
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined
): IceActionOutcome {
  if (!isElementVisible(el)) return { ok: false, visible: false, message: '目标不可见' };
  if (type === 'focus') {
    const target = el as HTMLElement;
    if (typeof target.focus !== 'function') {
      return { ok: false, visible: false, message: '目标不支持聚焦' };
    }
    if (!isNativelyFocusable(target)) target.setAttribute('tabindex', '-1');
    target.focus();
    if (!isActuallyFocused(el, doc)) {
      return { ok: false, visible: isElementVisible(el), message: '目标无法聚焦' };
    }
    return { ok: true, visible: isElementVisible(el) };
  }
  if (type === 'scroll') {
    const target = el as HTMLElement;
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({
        behavior: reducedMotionIn(doc) ? 'auto' : 'smooth',
        block: 'center'
      });
    }
    return { ok: true, visible: isElementVisible(el) };
  }
  if (type === 'highlight') {
    el.classList.add('ice-effect-highlight');
    const win = doc?.defaultView;
    const timer = win?.setTimeout ?? setTimeout;
    timer(
      () => {
        el.classList.remove('ice-effect-highlight');
      },
      reducedMotionIn(doc) ? 400 : 950
    );
    return { ok: true, visible: isElementVisible(el) };
  }
  // open_panel: a declared element action is activated by clicking it.
  const clickable = el as HTMLElement;
  if (typeof clickable.click === 'function') {
    clickable.click();
    return { ok: true, visible: isElementVisible(el) };
  }
  return { ok: false, visible: false, message: '目标不支持打开' };
}

function waitForCondition(
  doc: Document | undefined,
  check: () => boolean,
  timeoutMs = 800
): Promise<boolean> {
  if (check()) return Promise.resolve(true);
  const win = doc?.defaultView;
  const timer = win?.setTimeout ? win.setTimeout.bind(win) : setTimeout;
  const started = Date.now();
  return new Promise((resolve) => {
    const step = () => {
      if (check()) {
        resolve(true);
        return;
      }
      if (Date.now() - started >= timeoutMs) {
        resolve(false);
        return;
      }
      timer(step, 16);
    };
    timer(step, 0);
  });
}

/**
 * Reading home tabs (Z5's ReadingHomeView renders `[role="tab"][data-tab]` + `[data-panel]`).
 * Actions are semantic names, not selectors: the view's structure is resolved here once.
 */
export function readingHomeActions(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): Record<string, IcePageAction> {
  const tabs: Array<{ action: string; label: string; tab: 'daily' | 'shelf' | 'discover' | 'import'; title: string }> = [
    { action: 'open_daily_push', label: '打开今日推送', tab: 'daily', title: '今日推送' },
    { action: 'open_shelf', label: '打开书架', tab: 'shelf', title: '书架' },
    { action: 'open_discover', label: '打开发现', tab: 'discover', title: '发现' },
    { action: 'open_import', label: '打开导入', tab: 'import', title: '导入' }
  ];
  const map: Record<string, IcePageAction> = {};
  for (const item of tabs) {
    const findTab = (): HTMLElement | null =>
      doc?.querySelector<HTMLElement>(`[role="tab"][data-tab="${item.tab}"]`) ?? null;
    const findPanel = (): Element | null => doc?.querySelector(`[data-panel="${item.tab}"]`) ?? null;
    map[item.action] = {
      label: item.label,
      resolve: findTab,
      run: async () => {
        const tabEl = findTab();
        if (!tabEl) return { ok: false, visible: false, message: '未找到目标' };
        tabEl.click();
        // Verify the real accessibility state and visible panel, not just that a click was sent.
        const ready = await waitForCondition(
          doc,
          () =>
            findTab()?.getAttribute('aria-selected') === 'true' && isElementVisible(findPanel())
        );
        if (!ready) {
          const activeTab = findTab();
          if (!activeTab) return { ok: false, visible: false, message: '未找到目标' };
          if (activeTab.getAttribute('aria-selected') !== 'true') {
            return { ok: false, visible: false, message: `${item.title}未切换` };
          }
          const panel = findPanel();
          if (!panel) return { ok: false, visible: false, message: `未打开${item.title}` };
          return { ok: false, visible: false, message: `${item.title}不可见` };
        }
        return { ok: true, visible: true };
      }
    };
  }
  return map;
}

/** Wrap a DOM element found by the app itself as a declared semantic action (focus/scroll/highlight/open). */
export function elementAction(
  label: string,
  find: () => Element | null,
  options: { click?: boolean } = {}
): IcePageAction {
  return {
    label,
    resolve: find,
    run: async () => {
      const el = find();
      if (!el) return { ok: false, visible: false, message: '未找到目标' };
      if (!isElementVisible(el)) return { ok: false, visible: false, message: '目标不可见' };
      if (options.click) {
        const clickable = el as HTMLElement;
        if (typeof clickable.click !== 'function') {
          return { ok: false, visible: false, message: '目标不支持打开' };
        }
        clickable.click();
      }
      return { ok: true, visible: isElementVisible(el) };
    }
  };
}
