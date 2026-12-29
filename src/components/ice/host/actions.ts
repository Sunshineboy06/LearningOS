// Semantic page actions for the root Ice host (Z2).
//
// Pages declare action names in IcePageContext.availablePageActions; Ice effects may only use
// those names. The host resolves each name through this registry — never a raw URL or CSS
// selector from the model. Only real UI interactions live here.

import { isElementRendered, isElementVisible } from './pageContext';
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

function dispatchInput(el: Element, type: string, doc: Document | undefined) {
  const view = doc?.defaultView ?? (typeof window !== 'undefined' ? window : undefined);
  const EventCtor = view?.Event ?? Event;
  el.dispatchEvent(new EventCtor(type, { bubbles: true, cancelable: true }));
}

function setFormValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto =
    el.tagName === 'TEXTAREA'
      ? HTMLTextAreaElement.prototype
      : el.tagName === 'SELECT'
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
}

function textOfOption(option: HTMLOptionElement): string {
  return (option.label || option.textContent || option.value || '').replace(/\s+/g, ' ').trim();
}

function fillElementEffect(
  el: Element,
  params: Record<string, unknown> | undefined,
  doc: Document | undefined
): IceActionOutcome {
  const text = typeof params?.text === 'string' ? params.text : '';
  if (el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true') {
    return { ok: false, visible: true, message: '目标已禁用' };
  }
  if (!isElementVisible(el)) {
    try {
      (el as HTMLElement).scrollIntoView?.({ block: 'center', behavior: 'auto' });
    } catch {
      // Best-effort scroll before editing an offscreen field.
    }
  }
  const tag = el.tagName;
  if (tag === 'SELECT') {
    const select = el as HTMLSelectElement;
    const options = select.options ? Array.from(select.options) : Array.from(el.querySelectorAll('option'));
    const wanted = text.trim();
    if (!wanted) return { ok: false, visible: true, message: '请提供要选择的选项' };
    const exact = options.find(
      (option) => option.value === wanted || textOfOption(option as HTMLOptionElement) === wanted
    );
    const loose = exact ?? options.find(
      (option) =>
        option.value.trim().toLowerCase() === wanted.toLowerCase() ||
        textOfOption(option as HTMLOptionElement).toLowerCase() === wanted.toLowerCase()
    );
    if (!loose) return { ok: false, visible: true, message: '没有这个选项' };
    const value = loose.value;
    setFormValue(select, value);
    if (loose.selected === false) {
      for (const option of options) (option as HTMLOptionElement).selected = option === loose;
    }
    select.focus?.();
    dispatchInput(select, 'input', doc);
    dispatchInput(select, 'change', doc);
    return { ok: true, visible: isElementVisible(el) };
  }
  if (tag === 'INPUT') {
    const input = el as HTMLInputElement;
    const type = (input.type || el.getAttribute('type') || 'text').toLowerCase();
    if (type === 'checkbox' || type === 'radio') {
      const checked = /^(true|1|yes|on|勾选|选中|是)$/i.test(text.trim());
      if (input.checked !== checked) {
        if (typeof input.click === 'function') {
          input.click();
        } else {
          input.checked = checked;
          dispatchInput(input, 'input', doc);
          dispatchInput(input, 'change', doc);
        }
      }
      return { ok: true, visible: isElementVisible(el) };
    }
    if (type === 'file' || type === 'submit' || type === 'button' || type === 'reset' || type === 'image' || type === 'hidden') {
      return { ok: false, visible: true, message: '这个控件不能填写' };
    }
    if (input.readOnly) return { ok: false, visible: true, message: '输入框已锁定' };
    if (type === 'range') {
      const parsed = Number(text.trim());
      if (!text.trim() || !Number.isFinite(parsed)) {
        return { ok: false, visible: true, message: '请提供有效数值' };
      }
      const min = input.min !== '' && Number.isFinite(Number(input.min)) ? Number(input.min) : -Infinity;
      const max = input.max !== '' && Number.isFinite(Number(input.max)) ? Number(input.max) : Infinity;
      const clamped = Math.min(max, Math.max(min, parsed));
      setFormValue(input, String(clamped));
      input.focus?.();
      dispatchInput(input, 'input', doc);
      dispatchInput(input, 'change', doc);
      return { ok: true, visible: isElementVisible(el) };
    }
    setFormValue(input, text);
    input.focus?.();
    dispatchInput(input, 'input', doc);
    dispatchInput(input, 'change', doc);
    return { ok: true, visible: isElementVisible(el) };
  }
  if (tag === 'TEXTAREA') {
    const textarea = el as HTMLTextAreaElement;
    if (textarea.readOnly) return { ok: false, visible: true, message: '输入框已锁定' };
    setFormValue(textarea, text);
    textarea.focus?.();
    dispatchInput(textarea, 'input', doc);
    dispatchInput(textarea, 'change', doc);
    return { ok: true, visible: isElementVisible(el) };
  }
  const editable = el.getAttribute('contenteditable');
  if (editable !== null && editable.trim().toLowerCase() !== 'false') {
    el.textContent = text;
    dispatchInput(el, 'input', doc);
    return { ok: true, visible: isElementVisible(el) };
  }
  return { ok: false, visible: true, message: '目标不支持填写' };
}

/** Default focus / scroll / highlight / open-panel / fill behaviour on a resolved element. */
export function performElementEffect(
  type: IceDomEffectType,
  el: Element,
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
  params?: Record<string, unknown>
): IceActionOutcome {
  if (!isElementRendered(el)) return { ok: false, visible: false, message: '目标不可见' };
  if (type !== 'scroll' && !isElementVisible(el)) {
    try {
      (el as HTMLElement).scrollIntoView?.({ block: 'center', behavior: 'auto' });
    } catch {
      // Scrolling an offscreen target is best-effort; the action can still run when layout is absent.
    }
  }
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
    return { ok: true, visible: true };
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
  if (type === 'fill') return fillElementEffect(el, params, doc);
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
