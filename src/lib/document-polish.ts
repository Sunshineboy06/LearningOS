/**
 * Deterministic post-processing pipeline for Ice-generated HTML documents.
 * Runs safely without extra LLM calls to make generated documents cleaner, better structured
 * and resilient against common model formatting slips:
 * 1. Escapes stray math comparison `<` (e.g. `0 < x < 1`) before DOM parsing so text is never swallowed.
 * 2. Converts leftover inline Markdown (`**bold**`, `` `code` ``) inside prose nodes into semantic HTML.
 * 3. Deduplicates repeated top-level `<h1>` when a `.lo-cover-title` already presents the same title.
 * 4. Marks short/lightweight covers (`< 3` major sections and short length) with `is-compact` so they
 *    render as a crisp editorial header instead of an oversized empty title page.
 * 5. Ensures major sections have stable anchor IDs and repairs broken/empty `.lo-toc` navigation lists.
 */

import type { HtmlElementNode, HtmlNode } from './html-reader';

const KNOWN_HTML_TAG_RE = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)(?=[\s/>]|$)/;
const HTML_COMMENT_OR_DOCTYPE = /^<(?:!--|!DOCTYPE\b)/i;

/**
 * Escapes bare `<` characters that are clearly math comparisons (e.g. `0 < x < 1`, `a<b`) rather than
 * HTML tags, while leaving real tags and `<pre>` / `<figure>` JSON blocks untouched.
 */
export function protectMathLessThanInHtml(html: string): string {
  if (!html || !html.includes('<')) return html;
  let out = '';
  let i = 0;
  const n = html.length;
  while (i < n) {
    const ch = html[i];
    if (ch !== '<') {
      out += ch;
      i++;
      continue;
    }
    const rest = html.slice(i);
    if (HTML_COMMENT_OR_DOCTYPE.test(rest)) {
      const end = rest.startsWith('<!--') ? html.indexOf('-->', i + 4) : html.indexOf('>', i + 2);
      if (end >= 0) {
        const stop = rest.startsWith('<!--') ? end + 3 : end + 1;
        out += html.slice(i, stop);
        i = stop;
        continue;
      }
    }
    const tagMatch = KNOWN_HTML_TAG_RE.exec(rest);
    if (tagMatch) {
      const isClosing = tagMatch[1] === '/';
      const tagName = tagMatch[2].toLowerCase();
      const prevChar = i > 0 ? html[i - 1] : '';
      // Find matching `>` while verifying attribute-like syntax outside quotes.
      let j = i + tagMatch[0].length;
      let quote: string | null = null;
      let validTag = false;
      while (j < n) {
        const c = html[j];
        if (quote) {
          if (c === quote) quote = null;
          j++;
          continue;
        }
        if (c === '"' || c === "'") {
          quote = c;
          j++;
          continue;
        }
        if (c === '>') {
          validTag = true;
          j++;
          break;
        }
        if (c === '<') break; // Another `<` before `>` means this was not a tag.
        // Non-ASCII characters (e.g. Chinese prose after `a<b 时`) never appear outside quoted HTML attrs.
        if (c.charCodeAt(0) > 127) break;
        j++;
      }
      // Single-letter tag name directly after an alphanumeric operand (like `a<b` or `0<p`) without `>`
      // right after the tag name is a math comparison unless attributes have `=`.
      if (validTag && !isClosing && tagName.length === 1 && /[A-Za-z0-9)]/.test(prevChar)) {
        const attrPart = html.slice(i + tagMatch[0].length, j - 1).trim();
        if (attrPart && !attrPart.includes('=')) validTag = false;
      }
      if (validTag) {
        out += html.slice(i, j);
        i = j;
        continue;
      }
    }
    out += '&lt;';
    i++;
  }
  return out;
}

const SKIP_INLINE_MD_TAGS = new Set(['code', 'pre', 'kbd', 'samp', 'var', 'a', 'figure']);

/** Splits a plain text string (outside `$...$` math) to turn leftover `**bold**` and `` `code` `` into HTML nodes. */
function expandResidualInlineMarkdown(text: string): HtmlNode[] {
  if (!text.includes('**') && !text.includes('`')) return [{ kind: 'text', text }];
  // Protect math `$...$` / `$$...$$` segments first so LaTeX is never touched.
  const parts: Array<{ raw: string; isMath: boolean }> = [];
  const mathRe = /\$\$[\s\S]+?\$\$|\$(?!\s)[^$\n]+?(?<!\s)\$/g;
  let last = 0;
  for (const m of text.matchAll(mathRe)) {
    const idx = m.index ?? 0;
    if (idx > last) parts.push({ raw: text.slice(last, idx), isMath: false });
    parts.push({ raw: m[0], isMath: true });
    last = idx + m[0].length;
  }
  if (last < text.length) parts.push({ raw: text.slice(last), isMath: false });

  const out: HtmlNode[] = [];
  const tokenRe = /\*\*([^*\n]{1,120})\*\*|`([^`\n]{1,120})`/g;
  for (const part of parts) {
    if (part.isMath) {
      out.push({ kind: 'text', text: part.raw });
      continue;
    }
    let pos = 0;
    for (const m of part.raw.matchAll(tokenRe)) {
      const idx = m.index ?? 0;
      if (idx > pos) out.push({ kind: 'text', text: part.raw.slice(pos, idx) });
      if (m[1] !== undefined) {
        out.push({ kind: 'el', tag: 'strong', attrs: {}, children: [{ kind: 'text', text: m[1] }] });
      } else if (m[2] !== undefined) {
        out.push({ kind: 'el', tag: 'code', attrs: {}, children: [{ kind: 'text', text: m[2] }] });
      }
      pos = idx + m[0].length;
    }
    if (pos < part.raw.length) out.push({ kind: 'text', text: part.raw.slice(pos) });
  }
  return out;
}

function classListOf(node: HtmlElementNode): string[] {
  return typeof node.attrs.class === 'string' ? node.attrs.class.split(/\s+/).filter(Boolean) : [];
}

function hasClass(node: HtmlElementNode, name: string): boolean {
  return classListOf(node).includes(name);
}

function addClass(node: HtmlElementNode, name: string): void {
  const list = classListOf(node);
  if (!list.includes(name)) {
    list.push(name);
    node.attrs.class = list.join(' ');
  }
}

function nodeText(nodes: HtmlNode[]): string {
  let acc = '';
  for (const node of nodes) {
    if (node.kind === 'text') acc += node.text;
    else acc += nodeText(node.children);
  }
  return acc.replace(/\s+/g, ' ').trim();
}

function cloneAndPolishInline(nodes: HtmlNode[], skipMarkdown = false): HtmlNode[] {
  const out: HtmlNode[] = [];
  for (const node of nodes) {
    if (node.kind === 'text') {
      if (skipMarkdown) out.push({ ...node });
      else out.push(...expandResidualInlineMarkdown(node.text));
      continue;
    }
    const nextSkip = skipMarkdown || SKIP_INLINE_MD_TAGS.has(node.tag);
    out.push({
      kind: 'el',
      tag: node.tag,
      attrs: { ...node.attrs },
      children: cloneAndPolishInline(node.children, nextSkip)
    });
  }
  return out;
}

/**
 * Polishes a sanitized HTML AST for both in-app reading and PDF/standalone export:
 * - Cleans residual `**bold**` / `` `code` `` in prose
 * - Deduplicates repeated H1 matching `.lo-cover-title`
 * - Compacts oversized covers on short documents (< 3 sections and < 1400 chars)
 * - Repairs broken or empty `.lo-toc` anchor links against actual headings
 */
export function polishHtmlAst(inputNodes: HtmlNode[]): HtmlNode[] {
  const nodes = cloneAndPolishInline(inputNodes);
  let coverNode: HtmlElementNode | null = null;
  let coverTitle = '';
  let tocNode: HtmlElementNode | null = null;
  const headings: Array<{ node: HtmlElementNode; section?: HtmlElementNode; level: number; title: string; id: string }> = [];
  const usedIds = new Set<string>();

  const collectIds = (list: HtmlNode[]) => {
    for (const node of list) {
      if (node.kind !== 'el') continue;
      if (typeof node.attrs.id === 'string' && node.attrs.id) usedIds.add(node.attrs.id);
      collectIds(node.children);
    }
  };
  collectIds(nodes);

  let secCounter = 1;
  const nextId = () => {
    while (usedIds.has(`sec-${secCounter}`)) secCounter++;
    const id = `sec-${secCounter++}`;
    usedIds.add(id);
    return id;
  };

  const inspect = (list: HtmlNode[], parentSection?: HtmlElementNode) => {
    for (let i = 0; i < list.length; i++) {
      const node = list[i];
      if (node.kind !== 'el') continue;
      if (!coverNode && hasClass(node, 'lo-cover')) {
        coverNode = node;
        const titleEl = node.children.find(
          (c): c is HtmlElementNode => c.kind === 'el' && (hasClass(c, 'lo-cover-title') || c.tag === 'h1')
        );
        if (titleEl) coverTitle = nodeText(titleEl.children);
        continue;
      }
      if (!tocNode && hasClass(node, 'lo-toc')) {
        tocNode = node;
        continue;
      }
      // Deduplicate an immediate top-level H1 that repeats the cover title verbatim.
      if (coverTitle && node.tag === 'h1' && !hasClass(node, 'lo-cover-title')) {
        if (nodeText(node.children) === coverTitle) {
          list.splice(i, 1);
          i--;
          continue;
        }
      }
      const nextSection = node.tag === 'section' ? node : parentSection;
      if (node.tag === 'h2') {
        const title = nodeText(node.children);
        if (title) {
          let id = typeof node.attrs.id === 'string' && node.attrs.id
            ? node.attrs.id
            : typeof nextSection?.attrs.id === 'string' && nextSection.attrs.id
              ? nextSection.attrs.id
              : '';
          if (!id) {
            id = nextId();
            if (nextSection) nextSection.attrs.id = id;
            else node.attrs.id = id;
          }
          headings.push({ node, section: nextSection, level: 2, title, id });
        }
      }
      inspect(node.children, nextSection);
    }
  };
  inspect(nodes);

  // Compact cover on short documents so they feel crisp instead of top-heavy.
  if (coverNode) {
    const totalChars = nodeText(nodes).length;
    if (headings.length < 3 && totalChars < 1400) {
      addClass(coverNode, 'is-compact');
    }
  }

  // Verify `.lo-toc` links; rebuild automatically if empty or pointing to broken anchors.
  if (tocNode && headings.length > 0) {
    const links: string[] = [];
    const collectLinks = (list: HtmlNode[]) => {
      for (const n of list) {
        if (n.kind !== 'el') continue;
        if (n.tag === 'a' && typeof n.attrs.href === 'string' && n.attrs.href.startsWith('#')) {
          links.push(n.attrs.href.slice(1));
        }
        collectLinks(n.children);
      }
    };
    collectLinks((tocNode as HtmlElementNode).children);
    const broken = links.length === 0 || links.some((target) => !usedIds.has(target));
    if (broken) {
      const tocEl = tocNode as HtmlElementNode;
      const titleChild = tocEl.children.find((c): c is HtmlElementNode => c.kind === 'el' && hasClass(c, 'lo-toc-title'))
        ?? { kind: 'el' as const, tag: 'div', attrs: { class: 'lo-toc-title' }, children: [{ kind: 'text' as const, text: '目录' }] };
      const items: HtmlElementNode[] = headings.map((h) => ({
        kind: 'el',
        tag: 'li',
        attrs: {},
        children: [{
          kind: 'el',
          tag: 'a',
          attrs: { href: `#${h.id}` },
          children: [{ kind: 'text', text: h.title }]
        }]
      }));
      tocEl.children = [titleChild, { kind: 'el', tag: 'ol', attrs: {}, children: items }];
    }
  }

  return nodes;
}
