// IcePageContext collector helpers. Pure functions (plus DOM readers that degrade gracefully
// when there is no layout engine) so context collection is deterministic and testable.

import type { IcePageContext } from '../../../lib';
import { appRouteToHash, icePageForRoute, titleForAppRoute, type AppRoute } from './routes';

export const MAX_SELECTION_LENGTH = 400;
export const MAX_VISIBLE_ITEMS = 12;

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

/** True when the element is attached, not explicitly hidden and inside the viewport (when layout exists). */
export function isElementVisible(el: Element | null | undefined): boolean {
  if (!el || !(el instanceof Element) || !el.isConnected) return false;
  let node: Element | null = el;
  for (let depth = 0; depth < 32 && node; depth++, node = node.parentElement) {
    if (node.hasAttribute('hidden')) return false;
    if (node.getAttribute('aria-hidden') === 'true' && node !== el) return false;
    if (inlineStyleHidden(node)) return false;
    const style = safeStyleOf(node);
    if (style) {
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
        return false;
      }
    }
  }
  const own = safeStyleOf(el);
  if (own?.opacity === '0') return false;
  if (/opacity\s*:\s*0(?:\.0+)?(?:\s*;|\s*$)/i.test(el.getAttribute('style') ?? '')) return false;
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
  const push = (node: Element) => {
    if (out.length >= max) return;
    try {
      if (!isElementVisible(node)) return;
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
      : {})
  };
}
