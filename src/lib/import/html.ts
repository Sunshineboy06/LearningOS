import type { Block, BlockType, NewArticle } from '../types';
import { ImportError } from './errors';

const blockTypes: Record<string, BlockType> = {
  h1: 'h1', h2: 'h2', h3: 'h3', p: 'p', li: 'li', blockquote: 'quote', pre: 'pre'
};
const containers = new Set([
  'address', 'article', 'aside', 'div', 'dl', 'dt', 'dd', 'figcaption', 'figure',
  'footer', 'h4', 'h5', 'h6', 'header', 'main', 'ol', 'section', 'ul'
]);
const ignored = new Set([
  'audio', 'canvas', 'embed', 'iframe', 'img', 'input', 'link', 'noscript', 'object',
  'picture', 'script', 'source', 'style', 'svg', 'template', 'track', 'video'
]);

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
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
    for (const resource of doc.querySelectorAll('img, picture, iframe, object, embed, video, audio, link, source, track')) {
      resource.remove();
    }
    const result = new Readability(doc, { serializer: (node) => node }).parse();
    const blocks = result?.content ? htmlBlocks(result.content) : [];
    if (blocks.length === 0) throw new ImportError('empty', '网页没有可导入的正文');

    return {
      title: result?.title?.trim() || title || fallbackTitle?.trim() || blocks[0].text.slice(0, 60),
      kind: 'web',
      source: url,
      siteName: result?.siteName?.trim() || undefined,
      byline: result?.byline?.trim() || undefined,
      blocks
    };
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError('parse', '无法解析网页，请尝试复制正文后粘贴导入');
  }
}
