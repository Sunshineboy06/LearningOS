/**
 * Safe HTML reader: parses untrusted HTML into a whitelist AST rendered by Svelte templates.
 * Never executes scripts, never loads remote resources, never returns a string for {@html}.
 */

import { protectMathLessThanInHtml } from './document-polish';

export interface HtmlTextNode { kind: 'text'; text: string; }
export interface HtmlElementNode {
  kind: 'el';
  tag: string;
  attrs: Record<string, string | number | boolean>;
  children: HtmlNode[];
}
export type HtmlNode = HtmlTextNode | HtmlElementNode;

export interface HtmlReadResult {
  title?: string;
  nodes: HtmlNode[];
  text: string;
  html: string;
}

const DROP_TAGS = new Set([
  'script', 'style', 'noscript', 'template', 'iframe', 'object', 'embed', 'applet', 'frame', 'frameset',
  'form', 'input', 'textarea', 'button', 'select', 'option', 'optgroup', 'fieldset', 'legend',
  'link', 'meta', 'base', 'title', 'head', 'video', 'audio', 'source', 'track', 'canvas', 'svg', 'math',
  'dialog', 'menu'
]);

const VOID_TAGS = new Set(['br', 'hr', 'img']);

const ALLOWED_TAGS = new Set([
  'article', 'section', 'main', 'header', 'footer', 'aside', 'nav', 'div', 'span',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'blockquote', 'pre', 'code',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'caption', 'colgroup', 'col', 'a', 'img', 'figure', 'figcaption', 'details', 'summary',
  'strong', 'b', 'em', 'i', 'del', 's', 'strike', 'mark', 'small', 'sub', 'sup', 'kbd', 'samp', 'var'
]);

const GLOBAL_ATTRS = new Set(['id', 'title', 'dir', 'lang', 'role']);
const DOC_ID = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const ID_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'article', 'div', 'p', 'span', 'li', 'table', 'figure', 'details']);

/** Built-in document layout classes allowed through the sanitizer (screen CSS lives in HtmlReader, print CSS in print-html). */
export const DOC_CLASS_NAMES = [
  'lo-doc', 'lo-cover', 'is-compact', 'lo-cover-title', 'lo-cover-sub', 'lo-cover-meta', 'lo-meta-bar',
  'lo-toc', 'lo-toc-title', 'lo-section', 'lo-page-break', 'lo-grid', 'lo-compare', 'lo-card', 'lo-card-title',
  'lo-theorem', 'lo-answer-fold', 'lo-badge',
  'lo-callout', 'is-key', 'is-definition', 'is-note', 'is-tip', 'is-warn', 'is-mistake', 'is-extra', 'is-example', 'is-question', 'is-answer', 'is-summary',
  'lo-goals', 'lo-steps', 'lo-tag', 'lo-muted', 'lo-print-only', 'lo-screen-only',
  'lo-figure', 'lo-figure-diagram', 'lo-figure-scene3d', 'lo-figure-spec', 'lo-figure-grid', 'lo-figure-panel', 'lo-figure-step', 'is-multi', 'is-scene3d'
] as const;
const DOC_CLASS_SET = new Set<string>(DOC_CLASS_NAMES);

/** Keeps only whitelisted lo-* document classes; everything else is dropped. */
export function sanitizeDocClasses(raw: string): string | undefined {
  const kept = raw.trim().split(/\s+/).filter((token) => DOC_CLASS_SET.has(token));
  const unique = [...new Set(kept)];
  return unique.length ? unique.join(' ') : undefined;
}
const TAG_ATTRS: Record<string, Set<string>> = {
  a: new Set(['href']),
  img: new Set(['src', 'alt', 'width', 'height']),
  ol: new Set(['start', 'reversed', 'type']),
  ul: new Set(['type']),
  li: new Set(['value']),
  td: new Set(['colspan', 'rowspan', 'align', 'valign']),
  th: new Set(['colspan', 'rowspan', 'align', 'valign', 'scope']),
  tr: new Set(['align', 'valign']),
  col: new Set(['span']),
  colgroup: new Set(['span']),
  details: new Set(['open']),
  time: new Set(['datetime']),
  figure: new Set(['data-lo-diagram', 'data-lo-scene3d', 'data-lo-kind']),
};

const STYLE_PROPS = new Set([
  'color', 'background-color', 'background', 'font-weight', 'font-style', 'text-align', 'text-decoration',
  'font-size', 'line-height', 'letter-spacing', 'white-space', 'margin-top', 'margin-bottom',
  'margin-left', 'margin-right', 'padding', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
  'border', 'border-left', 'border-top', 'border-bottom', 'border-color', 'border-radius', 'border-width',
  'border-style', 'width', 'max-width', 'height', 'max-height', 'vertical-align', 'display'
]);

const UNSAFE_STYLE_VALUE = /(?:url\s*\(|expression\s*\(|javascript:|behavior\s*:|@import|-moz-binding|position\s*:|z-index\s*:)/i;
const SAFE_SIZE = /^(?:auto|none|\d+(?:\.\d+)?(?:px|em|rem|%|pt|cm|mm|vw|vh)?)$/i;
const SAFE_WIDTH_PROPS = new Set(['width', 'max-width', 'height', 'max-height', 'font-size', 'line-height', 'letter-spacing']);
const MAX_IMAGE_DATA_CHARS = 2_800_000;
const MAX_IMAGE_BLOB_URL_CHARS = 4096;
const MAX_NODES = 12_000;
const BLOB_IMAGE_URL = /^blob:(?:[a-z][a-z0-9+.-]*:\/\/[^/\s"'<>`\\]+|null)\/[^\s"'<>`\\]+$/i;

function cleanStyle(raw: string): string {
  const kept: string[] = [];
  for (const part of raw.split(';')) {
    const idx = part.indexOf(':');
    if (idx <= 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const value = part.slice(idx + 1).trim();
    if (!STYLE_PROPS.has(prop) || !value || value.length > 160 || UNSAFE_STYLE_VALUE.test(value)) continue;
    if (/[<>"`\\]/.test(value)) continue;
    if (SAFE_WIDTH_PROPS.has(prop) && !SAFE_SIZE.test(value)) continue;
    if (prop === 'display' && !/^(?:block|inline|inline-block|table|table-row|table-cell|list-item|flex|none)$/.test(value)) continue;
    if (prop === 'white-space' && !/^(?:normal|pre|pre-wrap|pre-line|nowrap)$/.test(value)) continue;
    if (prop === 'background' && !/^(?:#[\da-f]{3,8}|rgba?\([\d.,\s%]+\)|[a-z]+)$/i.test(value)) continue;
    kept.push(`${prop}:${value}`);
  }
  return kept.join(';');
}

function safeLink(raw: string): string | undefined {
  const value = raw.trim();
  if (!value || /[\u0000-\u001f\u007f]/.test(value)) return undefined;
  if (value.startsWith('#')) return DOC_ID.test(value.slice(1)) ? value : undefined;
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:') {
      return value.startsWith('mailto:') ? value : url.href;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function sameOriginBlobUrl(value: string): boolean {
  const match = /^blob:([a-z][a-z0-9+.-]*:\/\/[^/\s"'<>`\\]+|null)\//i.exec(value);
  if (!match) return false;
  const embedded = match[1].toLowerCase();
  const loc = (globalThis as { location?: { origin?: string; protocol?: string; host?: string } }).location;
  if (!loc?.origin) return false;
  if (loc.origin === 'null') {
    if (embedded === 'null') return true;
    return Boolean(loc.protocol && loc.host && embedded === `${loc.protocol}//${loc.host}`.toLowerCase());
  }
  const current = loc.origin.toLowerCase();
  if (embedded === current) return true;
  try {
    const parsed = new URL(loc.origin);
    if (embedded === parsed.origin.toLowerCase()) return true;
    if (parsed.protocol && parsed.host) {
      if (embedded === `${parsed.protocol}//${parsed.host}`.toLowerCase()) return true;
    }
  } catch {
    // Fall back to raw protocol/host comparison below.
  }
  if (loc.protocol && loc.host && embedded === `${loc.protocol}//${loc.host}`.toLowerCase()) return true;
  return false;
}

function safeImageSrc(raw: string): string | undefined {
  const value = raw.trim();
  if (value.length > MAX_IMAGE_DATA_CHARS) return undefined;
  if (/^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(value)) {
    return value.replace(/\s+/g, '');
  }
  if (value.length <= MAX_IMAGE_BLOB_URL_CHARS && BLOB_IMAGE_URL.test(value) && sameOriginBlobUrl(value)) {
    return value;
  }
  return undefined;
}

function alignValue(raw: string): string | undefined {
  const v = raw.trim().toLowerCase();
  return ['left', 'center', 'right', 'justify'].includes(v) ? v : undefined;
}

function sanitizeElement(el: Element, budget: { count: number }): HtmlNode[] {
  const tag = el.localName.toLowerCase();
  if (DROP_TAGS.has(tag)) return [];
  if (budget.count > MAX_NODES) return [];
  budget.count++;
  if (!ALLOWED_TAGS.has(tag)) {
    return Array.from(el.childNodes).flatMap((child) => sanitizeNode(child, budget));
  }
  const attrs: Record<string, string | number | boolean> = {};
  const allowed = TAG_ATTRS[tag];
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (name.startsWith('on')) continue;
    if (name === 'class') {
      const cleanClass = sanitizeDocClasses(attr.value);
      if (cleanClass) attrs.class = cleanClass;
      continue;
    }
    if (name === 'style') {
      const clean = cleanStyle(attr.value);
      if (clean) attrs.style = clean;
      continue;
    }
    if (GLOBAL_ATTRS.has(name)) {
      if (name === 'id') {
        if (!ID_TAGS.has(tag)) continue;
        const value = attr.value.trim();
        if (DOC_ID.test(value)) attrs.id = value;
        continue;
      }
      const value = attr.value.trim().slice(0, 120);
      if (value) attrs[name] = value;
      continue;
    }
    if (!allowed?.has(name)) continue;
    if (name === 'href') {
      const href = safeLink(attr.value);
      if (href) attrs.href = href;
    } else if (name === 'src') {
      const src = safeImageSrc(attr.value);
      if (src) attrs.src = src;
    } else if (name === 'align' || name === 'valign') {
      const value = alignValue(attr.value) ?? (name === 'valign' && ['top', 'middle', 'bottom'].includes(attr.value.toLowerCase()) ? attr.value.toLowerCase() : undefined);
      if (value) attrs[name] = value;
    } else if (['colspan', 'rowspan', 'span', 'start'].includes(name)) {
      const n = Number(attr.value);
      if (Number.isInteger(n) && n >= 0 && n <= (name === 'start' ? 1_000_000 : 50)) attrs[name] = n;
    } else if (name === 'open' || name === 'reversed') {
      attrs[name] = true;
    } else if (name === 'width' || name === 'height') {
      if (/^(?:\d{1,4}(?:px|%)?)$/.test(attr.value.trim())) attrs[name] = attr.value.trim();
    } else if (name === 'title' || name === 'alt' || name === 'lang' || name === 'dir' || name === 'scope' || name === 'type' || name === 'role') {
      const value = attr.value.trim().slice(0, 240);
      if (value) attrs[name] = value;
    } else if (tag === 'figure' && (name === 'data-lo-diagram' || name === 'data-lo-scene3d')) {
      const value = attr.value.trim();
      if (value && value.length <= 24000 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
        attrs[name] = value;
      }
    } else if (tag === 'figure' && name === 'data-lo-kind') {
      const kind = attr.value.trim().toLowerCase();
      if (kind === 'diagram' || kind === 'scene3d') attrs[name] = kind;
    }
  }
  // Support block-level JSON figure specs:
  // `<figure class="lo-figure" data-lo-kind="diagram"><pre class="lo-figure-spec">{...}</pre></figure>`
  // This avoids HTML attribute quote truncation (e.g. `f'(x)` inside single-quoted attributes).
  if (tag === 'figure' && !attrs['data-lo-diagram'] && !attrs['data-lo-scene3d']) {
    const declaredKind = attrs['data-lo-kind'] === 'scene3d'
      ? 'scene3d'
      : attrs['data-lo-kind'] === 'diagram'
        ? 'diagram'
        : null;
    const specEl = el.querySelector('pre.lo-figure-spec, code.lo-figure-spec, pre.lo-diagram, code.lo-diagram, pre.lo-scene3d, code.lo-scene3d');
    const inferredKind = declaredKind
      ?? (specEl?.classList.contains('lo-scene3d') ? 'scene3d'
        : specEl?.classList.contains('lo-diagram') ? 'diagram' : null);
    const rawText = (specEl ? specEl.textContent : declaredKind ? el.textContent : '')?.trim() ?? '';
    if (inferredKind && rawText && rawText.length <= 24000 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(rawText)) {
      attrs[inferredKind === 'scene3d' ? 'data-lo-scene3d' : 'data-lo-diagram'] = rawText;
      delete attrs['data-lo-kind'];
      return [{ kind: 'el', tag, attrs, children: [] }];
    }
  }
  if (tag === 'img' && !attrs.src) {
    attrs.remoteBlocked = true;
  }
  const children = VOID_TAGS.has(tag) ? [] : Array.from(el.childNodes).flatMap((child) => sanitizeNode(child, budget));
  return [{ kind: 'el', tag, attrs, children }];
}

function sanitizeNode(node: Node, budget: { count: number }): HtmlNode[] {
  if (budget.count > MAX_NODES) return [];
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.nodeValue ?? '').replace(/\u0000/g, '');
    if (!text) return [];
    budget.count++;
    return [{ kind: 'text', text }];
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return [];
  return sanitizeElement(node as Element, budget);
}

function collectText(nodes: HtmlNode[]): string {
  const parts: string[] = [];
  let inline = '';
  const flush = () => {
    const text = inline.replace(/\s+/g, ' ').trim();
    if (text) parts.push(text);
    inline = '';
  };
  const walk = (list: HtmlNode[]) => {
    for (const node of list) {
      if (node.kind === 'text') {
        inline += node.text;
        continue;
      }
      const block = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote', 'pre', 'tr', 'div', 'section', 'article', 'figure', 'figcaption', 'details', 'summary', 'dt', 'dd', 'hr', 'table', 'ul', 'ol', 'br'].includes(node.tag);
      if (block) flush();
      if (node.tag === 'br' || node.tag === 'hr') {
        inline += '\n';
        flush();
        continue;
      }
      if (node.tag === 'td' || node.tag === 'th') inline += ' ';
      walk(node.children);
      if (block) flush();
    }
  };
  walk(nodes);
  flush();
  return parts.join('\n\n');
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function serializeHtmlNodes(nodes: HtmlNode[]): string {
  const out: string[] = [];
  const write = (list: HtmlNode[]) => {
    for (const node of list) {
      if (node.kind === 'text') {
        out.push(escapeText(node.text));
        continue;
      }
      const attrs = Object.entries(node.attrs)
        .filter(([key]) => key !== 'remoteBlocked')
        .map(([key, value]) => value === true ? key : `${key}="${escapeAttr(String(value))}"`)
        .join(' ');
      out.push(`<${node.tag}${attrs ? ' ' + attrs : ''}>`);
      if (!VOID_TAGS.has(node.tag)) {
        write(node.children);
        out.push(`</${node.tag}>`);
      }
    }
  };
  write(nodes);
  return out.join('');
}

function cleanDocument(html: string): Document {
  const safeInput = protectMathLessThanInHtml(html);
  const doc = new DOMParser().parseFromString(safeInput, 'text/html');
  for (const node of Array.from(doc.querySelectorAll('script, style, iframe, object, embed, link, meta, base'))) {
    node.remove();
  }
  return doc;
}

/** Parse + sanitize HTML into an AST safe for native rendering. */
export function parseReadableHtml(html: string, fallbackTitle = ''): HtmlReadResult {
  if (typeof html !== 'string' || !html.trim()) return { nodes: [], text: '', html: '' };
  const doc = cleanDocument(html);
  const root = doc.body ?? doc.documentElement;
  const budget = { count: 0 };
  const nodes = Array.from(root.childNodes).flatMap((child) => sanitizeNode(child, budget));
  const text = collectText(nodes);
  const title = (doc.title || fallbackTitle || '').replace(/\s+/g, ' ').trim().slice(0, 240);
  return {
    ...(title ? { title } : {}),
    nodes,
    text,
    html: serializeHtmlNodes(nodes)
  };
}

export function sanitizeReadableHtml(html: string, fallbackTitle = ''): HtmlReadResult {
  return parseReadableHtml(html, fallbackTitle);
}

/** Extract a standalone HTML body fragment for print/PDF; always sanitized first. */
export function readableHtmlFragment(html: string): string {
  return parseReadableHtml(html).html;
}

export type HtmlPlainBlockType = 'h1' | 'h2' | 'h3' | 'p' | 'li' | 'quote' | 'pre';
export interface HtmlPlainBlock { type: HtmlPlainBlockType; text: string; }
export interface HtmlBlockEntry extends HtmlPlainBlock { node: HtmlElementNode; }

const BLOCK_CONTAINERS = new Set([
  'ul', 'ol', 'table', 'thead', 'tbody', 'tfoot', 'section', 'article', 'div', 'figure', 'details'
]);

function plainTextOf(nodes: HtmlNode[]): string {
  return collectText(nodes).replace(/\s+/g, ' ').trim();
}

/** Walk the sanitized AST in document order, yielding one entry per article block. */
export function collectHtmlBlocks(nodes: HtmlNode[]): HtmlBlockEntry[] {
  const entries: HtmlBlockEntry[] = [];
  const walk = (list: HtmlNode[]) => {
    for (const node of list) {
      if (node.kind !== 'el') continue;
      const text = plainTextOf(node.children);
      if (!text) continue;
      if (/^h[1-6]$/.test(node.tag)) {
        entries.push({ node, type: node.tag === 'h1' ? 'h1' : node.tag === 'h2' ? 'h2' : 'h3', text });
      } else if (node.tag === 'p') {
        entries.push({ node, type: 'p', text });
      } else if (node.tag === 'li') {
        entries.push({ node, type: 'li', text });
      } else if (node.tag === 'blockquote') {
        entries.push({ node, type: 'quote', text });
      } else if (node.tag === 'pre') {
        entries.push({ node, type: 'pre', text: collectText(node.children) });
      } else if (BLOCK_CONTAINERS.has(node.tag)) {
        walk(node.children);
      } else if (node.tag === 'tr') {
        const cells = node.children.filter((c): c is HtmlElementNode => c.kind === 'el' && (c.tag === 'td' || c.tag === 'th'));
        const line = cells.map((cell) => plainTextOf(cell.children)).filter(Boolean).join(' | ');
        if (line) entries.push({ node, type: 'p', text: line });
      }
    }
  };
  walk(nodes);
  return entries;
}

export function htmlToPlainBlocks(html: string): HtmlPlainBlock[] {
  return collectHtmlBlocks(parseReadableHtml(html).nodes).map(({ type, text }) => ({ type, text }));
}