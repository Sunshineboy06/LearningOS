// IcePageContext collector helpers. Pure functions (plus DOM readers that degrade gracefully
// when there is no layout engine) so context collection is deterministic and testable.

import type { IcePageContext, IcePageControl } from '../../../lib';
import { appRouteToHash, icePageForRoute, titleForAppRoute, type AppRoute } from './routes';

export const MAX_SELECTION_LENGTH = 400;
export const MAX_VISIBLE_ITEMS = 12;
export const MAX_PAGE_CONTROLS = 350;

function compact(value: string, max: number): string {
  const text = value.replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max) : text;
}

/** Trim a selection snapshot; empty selections become undefined. */
export function normalizeSelection(text: string | null | undefined): string | undefined {
  if (typeof text !== 'string') return undefined;
  const trimmed = text.replace(/\r\n/g, '\n').trim();
  if (!trimmed) return undefined;
  return trimmed.length > MAX_SELECTION_LENGTH ? trimmed.slice(0, MAX_SELECTION_LENGTH) : trimmed;
}

export function sanitizeVisibleItems(items: string[] | undefined): string[] {
  if (!Array.isArray(items)) return [];
  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const text = compact(item, 90);
    if (!text || out.includes(text)) continue;
    out.push(text);
    if (out.length >= MAX_VISIBLE_ITEMS) break;
  }
  return out;
}

export function sanitizePageActions(actions: string[] | undefined): string[] {
  if (!Array.isArray(actions)) return [];
  const out: string[] = [];
  for (const action of actions) {
    if (typeof action !== 'string') continue;
    const name = compact(action, 64);
    if (!name || out.includes(name)) continue;
    out.push(name);
  }
  return out;
}

export interface BuildPageContextInput {
  route: AppRoute;
  selection?: string;
  visibleItems?: string[];
  pending?: string;
  availablePageActions?: string[];
  articleTitle?: string;
  pageNumber?: number;
  pageCount?: number;
  controls?: IcePageControl[];
}

const CONTROL_SELECTOR = [
  'button',
  'a[href]',
  'summary',
  'input:not([type="hidden"])',
  'textarea',
  'select',
  '[role="button"]',
  '[role="tab"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[contenteditable=""]',
  '[contenteditable="true"]',
  '[contenteditable="plaintext-only"]',
  '[data-ice-control]'
].join(', ');

export interface CollectedControl {
  element: Element;
  label: string;
  role: string;
  state?: string;
  hint?: string;
  disabled?: boolean;
  options?: string[];
}

function sanitizePageControls(controls: IcePageControl[] | undefined): IcePageControl[] {
  if (!Array.isArray(controls)) return [];
  const out: IcePageControl[] = [];
  for (const raw of controls) {
    if (!raw || typeof raw !== 'object') continue;
    const target = typeof raw.target === 'string' ? raw.target.trim().slice(0, 160) : '';
    const label = typeof raw.label === 'string' ? compact(raw.label, 120) : '';
    const role = typeof raw.role === 'string' ? compact(raw.role, 24) || 'control' : 'control';
    if (!target || !label) continue;
    const control: IcePageControl = { target, label, role };
    if (typeof raw.state === 'string' && raw.state.trim()) control.state = compact(raw.state, 160);
    if (typeof raw.hint === 'string' && raw.hint.trim()) control.hint = compact(raw.hint, 120);
    if (raw.disabled === true) control.disabled = true;
    if (Array.isArray(raw.options)) {
      const options = raw.options
        .filter((v): v is string => typeof v === 'string' && Boolean(v.trim()))
        .slice(0, 24)
        .map((v) => compact(v, 60));
      if (options.length) control.options = options;
    }
    out.push(control);
    if (out.length >= MAX_PAGE_CONTROLS) break;
  }
  return out;
}

export interface ReaderStateSnapshot {
  articleTitle?: string;
  pageNumber?: number;
  pageCount?: number;
}

function positiveInt(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined;
}

/** Read the reader's visible article and page state from the page DOM. */
export function readReaderStateFromDocument(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined
): ReaderStateSnapshot {
  if (!doc) return {};
  try {
    const root = doc.querySelector('.reader-page');
    if (!root) return {};
    const title = compact(root.getAttribute('data-ice-article-title') ?? '', 160);
    const pageNumber = positiveInt(root.getAttribute('data-ice-page'));
    const pageCount = positiveInt(root.getAttribute('data-ice-page-count'));
    return {
      ...(title ? { articleTitle: title } : {}),
      ...(pageNumber ? { pageNumber } : {}),
      ...(pageCount ? { pageCount } : {})
    };
  } catch {
    return {};
  }
}

function sanitizeArticleTitle(value: string | undefined): string {
  return typeof value === 'string' ? compact(value, 160) : '';
}

/** Build the structured IcePageContext for the current app route and UI state. */
export function buildIcePageContext(input: BuildPageContextInput): IcePageContext {
  const route = input.route;
  const context: IcePageContext = {
    route: `#${appRouteToHash(route)}`,
    page: icePageForRoute(route),
    title: titleForAppRoute(route)
  };

  switch (route.name) {
    case 'space-detail':
      context.spaceId = route.id;
      if (route.tab) context.tab = route.tab;
      break;
    case 'lesson':
      context.lessonId = route.id;
      break;
    case 'read':
      context.articleId = route.id;
      if (route.tab) context.tab = route.tab;
      break;
    case 'reading':
      if (route.tab) context.tab = route.tab;
      break;
    case 'library':
      context.tab = 'read';
      break;
    case 'english':
      if (route.tab) context.tab = route.tab;
      break;
    case 'footprints':
      if (route.tab) context.tab = route.tab;
      break;
    case 'review':
      if (route.tab) context.tab = route.tab;
      if (route.spaceId) context.spaceId = route.spaceId;
      break;
    case 'exam':
      if (route.id) context.examPlanId = route.id;
      break;
    case 'settings':
      if (route.focus) context.tab = route.focus;
      break;
    case 'notifications':
      if (route.tab) context.tab = route.tab;
      break;
    case 'sites':
      context.tab = 'discover';
      break;
    default:
      break;
  }

  const selection = normalizeSelection(input.selection);
  if (selection) context.selection = selection;

  const visibleItems = sanitizeVisibleItems(input.visibleItems);
  if (visibleItems.length > 0) context.visibleItems = visibleItems;

  const pending = typeof input.pending === 'string' ? compact(input.pending, 160) : '';
  if (pending) context.pending = pending;

  const actions = sanitizePageActions(input.availablePageActions);
  if (actions.length > 0) context.availablePageActions = actions;

  const controls = sanitizePageControls(input.controls);
  if (controls.length > 0) context.controls = controls;

  if (route.name === 'read') {
    const articleTitle = sanitizeArticleTitle(input.articleTitle);
    if (articleTitle) context.articleTitle = articleTitle;
    if (typeof input.pageNumber === 'number' && Number.isFinite(input.pageNumber) && input.pageNumber > 0) {
      context.pageNumber = Math.floor(input.pageNumber);
    }
    if (typeof input.pageCount === 'number' && Number.isFinite(input.pageCount) && input.pageCount > 0) {
      context.pageCount = Math.floor(input.pageCount);
    }
  }

  return context;
}

function safeStyleOf(el: Element): CSSStyleDeclaration | null {
  try {
    if (typeof getComputedStyle !== 'function') return null;
    return getComputedStyle(el);
  } catch {
    return null;
  }
}

function inlineStyleHidden(el: Element): boolean {
  const style = (el as HTMLElement).style;
  if (!style || typeof style !== 'object') return false;
  // Read the attribute directly too: some DOM shims do not reflect every declaration on .style.
  const attr = el.getAttribute('style') ?? '';
  if (/display\s*:\s*none/i.test(attr)) return true;
  if (/visibility\s*:\s*(hidden|collapse)/i.test(attr)) return true;
  if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
    return true;
  }
  return false;
}

function isAncestorHidden(
  start: Element | null,
  cache?: WeakMap<Element, boolean>
): boolean {
  let node: Element | null = start;
  const chain: Element[] = [];
  let hidden = false;
  for (let depth = 0; depth < 31 && node; depth++, node = node.parentElement) {
    if (cache) {
      const cached = cache.get(node);
      if (cached !== undefined) {
        hidden = cached;
        break;
      }
      chain.push(node);
    }
    if (
      node.hasAttribute('hidden') ||
      node.getAttribute('aria-hidden') === 'true' ||
      inlineStyleHidden(node)
    ) {
      hidden = true;
      break;
    }
    const style = safeStyleOf(node);
    if (style && (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse')) {
      hidden = true;
      break;
    }
  }
  if (cache && chain.length > 0) {
    for (const item of chain) cache.set(item, hidden);
  }
  return hidden;
}

/** True when the element is attached and not hidden by ancestors or its own styles. */
export function isElementRendered(
  el: Element | null | undefined,
  ancestorHiddenCache?: WeakMap<Element, boolean>
): boolean {
  if (!el || !(el instanceof Element) || !el.isConnected) return false;
  if (el.hasAttribute('hidden') || inlineStyleHidden(el)) return false;
  if (/opacity\s*:\s*0(?:\.0+)?(?:\s*;|\s*$)/i.test(el.getAttribute('style') ?? '')) return false;
  const parent = el.parentElement;
  if (parent && ancestorHiddenCache?.get(parent) === true) return false;
  const own = safeStyleOf(el);
  if (own) {
    if (
      own.display === 'none' ||
      own.visibility === 'hidden' ||
      own.visibility === 'collapse' ||
      own.opacity === '0'
    ) {
      return false;
    }
  }
  if (parent && isAncestorHidden(parent, ancestorHiddenCache)) return false;
  return true;
}

/** True when a rendered element intersects the viewport (or when no layout box exists). */
export function isElementInViewport(el: Element): boolean {
  let rect: DOMRect | null = null;
  try {
    rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
  } catch {
    rect = null;
  }
  if (rect && (rect.width > 0 || rect.height > 0)) {
    const view = el.ownerDocument?.defaultView;
    const vw = view?.innerWidth ?? 0;
    const vh = view?.innerHeight ?? 0;
    if (vw > 0 && vh > 0) {
      return rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw;
    }
  }
  // No layout box measured (happy-dom / display:contents): rely on the computed-style checks above.
  return true;
}

/** True when the element is attached, not explicitly hidden and inside the viewport (when layout exists). */
export function isElementVisible(el: Element | null | undefined): boolean {
  if (!isElementRendered(el)) return false;
  return isElementInViewport(el!);
}

const FORM_SELECTION_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'OPTION']);
const EDITING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

function hasEditableAncestor(node: Element | null): boolean {
  let current: Element | null = node;
  for (let depth = 0; current && depth < 64; depth++, current = current.parentElement) {
    const editable = current.getAttribute('contenteditable');
    // Exclude contenteditable="", "true", "plaintext-only" and any other editable value,
    // while allowing explicit contenteditable="false".
    if (editable !== null && editable.trim().toLowerCase() !== 'false') return true;
    if ((current as HTMLElement).isContentEditable === true) return true;
  }
  return false;
}

function isEditingControl(node: Element | null): boolean {
  let current: Element | null = node;
  for (let depth = 0; current && depth < 64; depth++, current = current.parentElement) {
    if (EDITING_TAGS.has(current.tagName)) return true;
  }
  return hasEditableAncestor(node);
}

function isExcludedSelectionNode(node: Element | null): boolean {
  let current: Element | null = node;
  for (let depth = 0; current && depth < 64; depth++, current = current.parentElement) {
    if (FORM_SELECTION_TAGS.has(current.tagName)) return true;
  }
  return hasEditableAncestor(node);
}

function selectionContainer(doc: Document): Element | null {
  return (
    doc.querySelector('.main-area') ??
    doc.querySelector('main, [role="main"]') ??
    doc.body ??
    doc.documentElement
  );
}

function elementForNode(node: Node | null | undefined): Element | null {
  if (!node) return null;
  if (node.nodeType === 1) return node as Element;
  return node.parentElement;
}

/** Read the current text selection inside the main content area outside form controls/editors. */
export function readSelectionText(doc: Document | undefined = typeof document !== 'undefined' ? document : undefined): string | undefined {
  if (!doc) return undefined;
  try {
    const active = doc.activeElement;
    // Editing controls own their text; a focused toolbar button does not invalidate a page selection.
    if (active && isEditingControl(active)) return undefined;
    const selection = doc.defaultView?.getSelection?.() ?? null;
    if (!selection || selection.rangeCount === 0) return undefined;
    const container = selectionContainer(doc);
    if (!container) return undefined;
    const anchorEl = elementForNode(selection.anchorNode);
    const focusEl = elementForNode(selection.focusNode) ?? anchorEl;
    if (!anchorEl || !focusEl) return undefined;
    // Both selection endpoints must live inside the main content area and outside excluded controls.
    if (!container.contains(anchorEl) || !container.contains(focusEl)) return undefined;
    if (isExcludedSelectionNode(anchorEl) || isExcludedSelectionNode(focusEl)) return undefined;
    return normalizeSelection(selection.toString());
  } catch {
    return undefined;
  }
}

/** Collect visible key headings / explicitly marked items inside the main area. */
export function collectVisibleItems(root: ParentNode | null | undefined, max = MAX_VISIBLE_ITEMS): string[] {
  if (!root) return [];
  const out: string[] = [];
  const ancestorHiddenCache = new WeakMap<Element, boolean>();
  const push = (node: Element) => {
    if (out.length >= max) return;
    try {
      if (!isElementRendered(node, ancestorHiddenCache) || !isElementInViewport(node)) return;
      const text = compact(node.textContent ?? '', 90);
      if (!text || out.includes(text)) return;
      out.push(text);
    } catch {
      // A DOM shim rejecting a style query must never break context collection.
    }
  };
  try {
    for (const node of Array.from(root.querySelectorAll('[data-ice-item]'))) push(node);
    for (const node of Array.from(root.querySelectorAll('h1, h2, h3'))) push(node);
  } catch {
    // Ignore selector errors from exotic roots.
  }
  return out;
}

export function collectVisibleItemsFromDocument(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
  max = MAX_VISIBLE_ITEMS
): string[] {
  if (!doc) return [];
  try {
    return collectVisibleItems(doc.querySelector('.main-area') ?? doc.body, max);
  } catch {
    return [];
  }
}

function controlLabel(el: Element, role: string): string {
  const direct = (name: string, max = 80) => {
    const value = el.getAttribute(name);
    return value ? compact(value, max) : '';
  };
  const labelled = direct('data-ice-label');
  if (labelled) return labelled;
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map((id) => el.ownerDocument?.getElementById(id)?.textContent ?? '')
      .map((part) => compact(part, 80))
      .filter(Boolean)
      .join(' ');
    if (text) return text;
  }
  const aria = direct('aria-label');
  if (aria) return aria;

  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    const labels = (el as HTMLInputElement & { labels?: ArrayLike<HTMLLabelElement> }).labels;
    if (labels && labels.length) {
      for (const label of Array.from(labels)) {
        const text = compact(label.textContent ?? '', 80);
        if (text) return text;
      }
    }
    const closestLabel = el.closest('label');
    const closestText = closestLabel ? compact(closestLabel.textContent ?? '', 80) : '';
    if (closestText) return closestText;
    const id = el.getAttribute('id');
    if (id && el.ownerDocument) {
      const linked = Array.from(el.ownerDocument.querySelectorAll('label[for]')).find(
        (label) => label.getAttribute('for') === id
      );
      const text = linked ? compact(linked.textContent ?? '', 80) : '';
      if (text) return text;
    }
    const placeholder = direct('placeholder');
    if (placeholder) return placeholder;
    if (tag === 'INPUT') {
      const type = (el.getAttribute('type') ?? 'text').toLowerCase();
      if (type === 'submit' || type === 'button' || type === 'reset') {
        const value = direct('value');
        if (value) return value;
      }
    }
    const name = direct('name');
    if (name) return name;
  }

  const title = direct('title');
  if (title) return title;
  const submitValue = tag === 'INPUT' ? direct('value') : '';
  if (submitValue && ['button', 'submit', 'reset'].includes((el.getAttribute('type') ?? '').toLowerCase())) {
    return submitValue;
  }
  const text = compact(el.textContent ?? '', 80);
  if (text) return text;
  const imgAlt = el.querySelector('img[alt]')?.getAttribute('alt');
  if (imgAlt) return compact(imgAlt, 80);
  const svgTitle = el.querySelector('svg title')?.textContent;
  if (svgTitle) return compact(svgTitle, 80);
  const tooltip = direct('data-tooltip') || direct('data-tip');
  if (tooltip) return tooltip;
  if (role === 'link') return '链接';
  if (role === 'button') return '按钮';
  if (role === 'input' || role === 'textarea' || role === 'searchbox') return '输入框';
  if (role === 'select') return '下拉选择';
  return '控件';
}

function controlRole(el: Element): string {
  const explicit = compact(el.getAttribute('role') ?? '', 24).toLowerCase();
  if (explicit) return explicit;
  const tag = el.tagName;
  if (tag === 'INPUT') {
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    if (type === 'checkbox') return 'checkbox';
    if (type === 'radio') return 'radio';
    if (type === 'range') return 'slider';
    if (type === 'button' || type === 'submit' || type === 'reset' || type === 'image') return 'button';
    if (type === 'file') return 'file';
    if (type === 'search') return 'searchbox';
    return 'input';
  }
  if (tag === 'TEXTAREA') return 'textarea';
  if (tag === 'SELECT') return 'select';
  if (tag === 'BUTTON') return 'button';
  if (tag === 'A') return 'link';
  if (tag === 'SUMMARY') return 'summary';
  if (el.getAttribute('contenteditable') !== null) return 'input';
  return 'control';
}

function isDisabledControl(el: Element): boolean {
  return el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true';
}

function ariaBool(el: Element, name: string): string | undefined {
  const value = el.getAttribute(name);
  return value === null ? undefined : value;
}

function controlState(el: Element, role: string): Pick<CollectedControl, 'state' | 'disabled' | 'options'> {
  const tag = el.tagName;
  const disabled = isDisabledControl(el);
  const states: string[] = [];
  if (disabled) states.push('已禁用');

  if (role === 'checkbox' || role === 'switch') {
    const checked = (el as HTMLInputElement).checked === true || el.getAttribute('aria-checked') === 'true' || el.hasAttribute('checked');
    states.push(checked ? '已勾选' : '未勾选');
  } else if (role === 'radio') {
    const checked = (el as HTMLInputElement).checked === true || el.getAttribute('aria-checked') === 'true' || el.hasAttribute('checked');
    states.push(checked ? '已选中' : '未选中');
  } else if (el.getAttribute('aria-checked') !== null) {
    const value = el.getAttribute('aria-checked');
    states.push(value === 'mixed' ? '部分选中' : value === 'true' ? '已勾选' : '未勾选');
  }

  const pressed = ariaBool(el, 'aria-pressed');
  if (pressed === 'true') states.push('已按下');
  if (pressed === 'false') states.push('未按下');
  const selected = ariaBool(el, 'aria-selected');
  if (selected === 'true') states.push('已选中');
  if (selected === 'false') states.push('未选中');
  const expanded = ariaBool(el, 'aria-expanded');
  if (expanded === 'true') states.push('已展开');
  if (expanded === 'false') states.push('已收起');

  if (role === 'slider') {
    const valueText = compact(el.getAttribute('aria-valuetext') ?? '', 60);
    const current = valueText || compact((el as HTMLInputElement).value || el.getAttribute('aria-valuenow') || '', 40);
    const min = compact(el.getAttribute('min') ?? el.getAttribute('aria-valuemin') ?? '', 24);
    const max = compact(el.getAttribute('max') ?? el.getAttribute('aria-valuemax') ?? '', 24);
    if (current) {
      states.push(min || max ? `当前值：${current}（范围 ${min || '0'}–${max || '100'}）` : `当前值：${current}`);
    }
  }

  let options: string[] | undefined;
  if (tag === 'SELECT') {
    const select = el as HTMLSelectElement;
    const rawOptions = select.options ? Array.from(select.options) : Array.from(el.querySelectorAll('option'));
    options = rawOptions
      .map((option) => compact(option.label || option.textContent || option.value || '', 60))
      .filter(Boolean)
      .slice(0, 24);
    const selectedOption = rawOptions.find((option) => option.selected) as HTMLOptionElement | undefined;
    if (selectedOption) {
      const current = compact(selectedOption.label || selectedOption.textContent || selectedOption.value || '', 60);
      if (current) states.push(`当前：${current}`);
    }
  }

  return {
    ...(states.length ? { state: states.join('，') } : {}),
    ...(disabled ? { disabled: true } : {}),
    ...(options?.length ? { options } : {})
  };
}

/**
 * Every visible button, link, tab, input, select and clickable control in the page, including
 * dialogs outside `.main-area`. Ice's own floating UI and embedded companion panels are skipped.
 */
export function collectInteractiveControls(
  doc: Document | undefined = typeof document !== 'undefined' ? document : undefined,
  max = MAX_PAGE_CONTROLS
): CollectedControl[] {
  if (!doc?.body || max <= 0) return [];
  let nodes: Element[];
  try {
    nodes = Array.from(doc.body.querySelectorAll(CONTROL_SELECTOR));
  } catch {
    return [];
  }
  const inViewport: CollectedControl[] = [];
  const offscreenControls: CollectedControl[] = [];
  const seen = new Set<Element>();
  const ancestorHiddenCache = new WeakMap<Element, boolean>();
  for (const el of nodes) {
    if (seen.has(el)) continue;
    seen.add(el);
    try {
      if (el.closest('[data-ice-host], [data-ice-panel], [data-ice-pet], [data-ice-entry], .companion, [data-ice-ignore]')) continue;
      const ancestor = el.parentElement?.closest(CONTROL_SELECTOR);
      if (ancestor && ancestor !== el) continue;
      if (!isElementRendered(el, ancestorHiddenCache)) continue;
      const offscreen = !isElementInViewport(el);
      if (offscreen && inViewport.length + offscreenControls.length >= max) continue;
      const role = controlRole(el);
      const label = controlLabel(el, role);
      const { state, disabled, options } = controlState(el, role);
      const placeholder = el.getAttribute('placeholder');
      const title = el.getAttribute('title');
      const tip = el.getAttribute('data-tooltip') || el.getAttribute('data-tip');
      const hint = [placeholder, tip, title]
        .map((value) => (value ? compact(value, 80) : ''))
        .find((value) => value && value !== label);
      const fullState = [state, offscreen ? '在屏幕外，操作时会自动滚动' : ''].filter(Boolean).join('，');
      const entry: CollectedControl = {
        element: el,
        label,
        role,
        ...(fullState ? { state: fullState } : {}),
        ...(hint ? { hint } : {}),
        ...(disabled ? { disabled: true } : {}),
        ...(options?.length ? { options } : {})
      };
      if (offscreen) {
        offscreenControls.push(entry);
      } else {
        inViewport.push(entry);
        if (inViewport.length >= max) break;
      }
    } catch {
      // A DOM shim rejecting a style/attribute query must never break control collection.
    }
  }
  return [...inViewport, ...offscreenControls].slice(0, max);
}

/** Plain JSON-safe copy for context snapshots handed to core. */
export function clonePageContext(context: IcePageContext): IcePageContext {
  return {
    route: context.route,
    page: context.page,
    title: context.title,
    ...(context.tab ? { tab: context.tab } : {}),
    ...(context.spaceId ? { spaceId: context.spaceId } : {}),
    ...(context.lessonId ? { lessonId: context.lessonId } : {}),
    ...(context.articleId ? { articleId: context.articleId } : {}),
    ...(context.examPlanId ? { examPlanId: context.examPlanId } : {}),
    ...(context.wordbookId ? { wordbookId: context.wordbookId } : {}),
    ...(context.selection ? { selection: context.selection } : {}),
    ...(context.visibleItems?.length ? { visibleItems: [...context.visibleItems] } : {}),
    ...(context.pending ? { pending: context.pending } : {}),
    ...(context.availablePageActions?.length
      ? { availablePageActions: [...context.availablePageActions] }
      : {}),
    ...(context.articleTitle ? { articleTitle: context.articleTitle } : {}),
    ...(context.pageNumber ? { pageNumber: context.pageNumber } : {}),
    ...(context.pageCount ? { pageCount: context.pageCount } : {}),
    ...(context.controls?.length
      ? {
          controls: context.controls.map((control) => ({
            ...control,
            ...(control.options ? { options: [...control.options] } : {})
          }))
        }
      : {})
  };
}
