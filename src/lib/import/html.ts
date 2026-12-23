import type { Block, BlockType, NewArticle } from '../types';
import { ImportError } from './errors';
import { cleanImportedTitle } from '../text-garble';

const blockTypes: Record<string, BlockType> = {
  h1: 'h1', h2: 'h2', h3: 'h3', p: 'p', li: 'li', blockquote: 'quote', pre: 'pre'
};
const containers = new Set([
  'address', 'article', 'aside', 'div', 'dl', 'dt', 'dd', 'figcaption', 'figure',
  'footer', 'h4', 'h5', 'h6', 'header', 'main', 'ol', 'section', 'ul'
]);
const ignored = new Set([
  'audio', 'button', 'canvas', 'embed', 'iframe', 'img', 'input', 'link', 'noscript', 'object',
  'picture', 'script', 'source', 'style', 'svg', 'template', 'track', 'video'
]);
const BYLINE = '[rel~="author"], [itemprop="author"], .byline, [data-component*="byline" i], [data-testid="byline"]';
const ARTICLE_CHROME = 'aside, nav, footer, details, [role="navigation"], [hidden], [aria-hidden="true"]';
const SHARE = /^(?:share(?:\s*(?:[-–—:·]\s*|on\s+)(?:we\s?chat|facebook|linkedin|x))?|we\s?chat|分享(?:到微信)?|微信)$/i;
const DOWNLOAD = /^(?:(?:view|download)\s+)?(?:pdf|html)(?:\s+\(experimental\))?$/i;
const HISTORY = /^(?:submission|revision|version) history$/i;

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function articleByline(doc: Document): string | undefined {
  const candidates = [...doc.querySelectorAll(BYLINE)].filter((el) => !el.closest(ARTICLE_CHROME));
  const authors = new Set<string>();
  for (const el of candidates) {
    if (el.parentElement?.closest(BYLINE) || (el.textContent?.length ?? 0) > 500) continue;
    if (el.matches('a, span') && el.parentElement?.closest('p')) continue;
    if ([...el.querySelectorAll('p')].some((p) => (p.textContent?.length ?? 0) > 140)) continue;
    const copy = el.cloneNode(true) as Element;
    for (const node of copy.querySelectorAll('time, button, [role="button"], [hidden], [aria-hidden="true"]')) node.remove();
    const text = doc.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    for (let node = text.nextNode(); node; node = text.nextNode()) {
      const value = collapse(node.textContent ?? '');
      if (value) parts.push(value);
    }
    const byline = parts.join(' ').replace(/\s+([,;])/g, '$1').replace(/^by\s+/i, '');
    if (!byline || byline.length > 240) continue;
    authors.add(byline);
    el.remove();
  }
  return authors.size ? [...authors].join(', ') : undefined;
}

function removePageControls(doc: Document): void {
  for (const el of doc.querySelectorAll('a, button, [role="button"], p, span, [class*="share" i]')) {
    const text = collapse(el.textContent ?? '');
    const surroundingProse = el.parentElement?.closest('p, li, blockquote');
    const standalone = !surroundingProse || collapse(surroundingProse.textContent ?? '') === text;
    const shareControl = SHARE.test(text) && (standalone || el.matches('button, [role="button"]'));
    const downloadControl = el.matches('a') && DOWNLOAD.test(text) &&
      (el.hasAttribute('download') || /\bdownload\b/i.test(el.className + ' ' + el.id));
    if (shareControl || downloadControl) el.remove();
  }
  for (const heading of doc.querySelectorAll('h2, h3, h4')) {
    const parent = heading.parentElement;
    if (parent && HISTORY.test(collapse(heading.textContent ?? '')) &&
      (/(?:submission|revision|version)[-_ ]history/i.test(parent.className + ' ' + parent.id) ||
        [...parent.querySelectorAll('a')].filter((link) => /^\[v\d+\]$/i.test(collapse(link.textContent ?? ''))).length >= 2)) {
      parent.remove();
    }
  }
}

function readText(node: Node, skipLists = false): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const { localName, childNodes } = node as Element;
  if (ignored.has(localName)) return '';
  if (skipLists && (localName === 'ol' || localName === 'ul')) return '';
  if (localName === 'br') return ' ';
  const text = Array.from(childNodes, (child) => readText(child, skipLists)).join('');
  if (Object.hasOwn(blockTypes, localName) || containers.has(localName) || localName === 'td' || localName === 'th') {
    return ' ' + text + ' ';
  }
  return text;
}

function htmlBlocks(root: Node): Block[] {
  const blocks: Block[] = [];
  function add(type: BlockType, text: string) {
    const normalized = collapse(text);
    if (normalized) blocks.push({ type, text: normalized });
  }

  function walk(parent: Node) {
    let inlineText = '';
    for (const child of parent.childNodes) {
      const element = child.nodeType === Node.ELEMENT_NODE ? child as Element : null;
      const tag = element?.localName ?? '';
      if (!element || !Object.hasOwn(blockTypes, tag) && !containers.has(tag) && tag !== 'table') {
        inlineText += readText(child);
        continue;
      }
      add('p', inlineText);
      inlineText = '';

      if (tag === 'table') {
        for (const row of (element as HTMLTableElement).rows) {
          add('p', Array.from(row.cells, (cell) => readText(cell)).join(' '));
        }
      } else if (Object.hasOwn(blockTypes, tag)) {
        add(blockTypes[tag], readText(element, tag === 'li'));
        if (tag === 'li') {
          for (const list of element.querySelectorAll('ol, ul')) {
            if (list.parentElement?.closest('ol, ul') === element.closest('ol, ul')) walk(list);
          }
        }
      } else {
        walk(element);
      }
    }
    add('p', inlineText);
  }

  walk(root);
  return blocks;
}

function articleLead(doc: Document): Block[] {
  const title = collapse(doc.title).toLowerCase();
  const headings = [...doc.querySelectorAll('article h1, main h1, [role="main"] h1')]
    .filter((el) => !el.closest(ARTICLE_CHROME));
  const heading = headings.find((el) => {
    const text = collapse(el.textContent ?? '').toLowerCase();
    return text && (title.includes(text) || title.length > 3 && text.includes(title));
  }) ?? (headings.length === 1 ? headings[0] : undefined);
  const region = heading?.closest('article, main, [role="main"]');
  if (!heading || !region) return [];

  const lead: Block[] = [];
  let afterHeading = false;
  for (const node of region.querySelectorAll('h1, h2, h3, p')) {
    if (node.closest(ARTICLE_CHROME)) continue;
    if (!afterHeading) {
      afterHeading = node === heading;
      continue;
    }
    if (node.localName !== 'p') break;
    const text = collapse(readText(node));
    if (text.length >= 40 && !/^by\s+[\p{L}]+.{0,120}\|/iu.test(text)) lead.push({ type: 'p', text });
  }
  return lead;
}

function restoreLead(lead: Block[], blocks: Block[]): Block[] {
  // Readability may select a nested body without its sibling introduction.
  if (!lead.length || !blocks.length) return blocks;
  const seen = new Set(blocks.map((block) => block.text));
  const firstMatch = lead.findIndex((block) => seen.has(block.text));
  const prefix = firstMatch < 0 ? lead : lead.slice(0, firstMatch);
  return [...prefix, ...blocks];
}

export async function extractHtml(html: string, url?: string, fallbackTitle?: string): Promise<NewArticle> {
  if (!html.trim()) throw new ImportError('empty', '网页没有可导入的正文');

  try {
    const { Readability } = await import('@mozilla/readability');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    for (const base of doc.querySelectorAll('base')) base.remove();
    if (url) {
      const base = doc.createElement('base');
      base.href = url;
      doc.head.prepend(base);
    }
    const title = doc.title.trim();
    for (const resource of doc.querySelectorAll(
      'img, picture, iframe, object, embed, video, audio, link, source, track, details:not([open])'
    )) {
      resource.remove();
    }
    removePageControls(doc);
    const citationAuthors = [...new Set([...doc.querySelectorAll<HTMLMetaElement>('meta[name="citation_author"]')]
      .map((meta) => collapse(meta.content)).filter(Boolean))];
    const byline = articleByline(doc) || citationAuthors.join(' · ');
    const lead = articleLead(doc);
    const result = new Readability(doc, { serializer: (node) => node }).parse();
    const blocks = result?.content ? restoreLead(lead, htmlBlocks(result.content)) : lead;
    if (blocks.length === 0) throw new ImportError('empty', '网页没有可导入的正文');
    const contentNode = result?.content as Element | string | undefined;
    const rawMarkup = contentNode && typeof contentNode === 'object'
      ? contentNode.outerHTML
      : typeof contentNode === 'string' ? contentNode : '';
    const { sanitizeReadableHtml } = await import('../html-reader');
    const sanitized = rawMarkup ? sanitizeReadableHtml(rawMarkup) : undefined;

    return {
      title: cleanImportedTitle(
        [result?.title, title, fallbackTitle, blocks[0].text.slice(0, 60)],
        '未命名网页'
      ),
      kind: 'web',
      source: url,
      siteName: result?.siteName?.trim() || undefined,
      byline: byline || result?.byline?.trim() || undefined,
      ...(sanitized?.html ? { rawHtml: sanitized.html } : {}),
      blocks
    };
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError('parse', '无法解析网页，请尝试复制正文后粘贴导入');
  }
}
