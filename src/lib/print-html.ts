import { parseMarkdown, sanitizeUrl, type MathNode, type MdBlock, type MdInline } from './markdown';
import { sanitizeReadableHtml } from './html-reader';
import { isDesktopShell } from './desktop-env';
import { request, token } from './storage/api';

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function mathToHtml(node: MathNode): string {
  const wrap = (tag: string, inner: string, attrs = '') => `<${tag}${attrs}>${inner}</${tag}>`;
  switch (node.kind) {
    case 'mi': return wrap('mi', escapeHtml(node.text), node.variant ? ` mathvariant="${node.variant}"` : '');
    case 'mn': return wrap('mn', escapeHtml(node.text));
    case 'mo': return wrap('mo', escapeHtml(node.text));
    case 'mtext': return wrap('mtext', escapeHtml(node.text));
    case 'mspace': return `<mspace width="${escapeHtml(node.width)}"></mspace>`;
    case 'mrow': return wrap('mrow', node.children.map(mathToHtml).join(''));
    case 'mfrac': return wrap('mfrac', wrap('mrow', node.numerator.map(mathToHtml).join('')) + wrap('mrow', node.denominator.map(mathToHtml).join('')));
    case 'msqrt': return wrap('msqrt', wrap('mrow', node.content.map(mathToHtml).join('')));
    case 'mroot': return wrap('mroot', wrap('mrow', node.content.map(mathToHtml).join('')) + wrap('mrow', node.index.map(mathToHtml).join('')));
    case 'msup': return wrap('msup', wrap('mrow', node.base.map(mathToHtml).join('')) + wrap('mrow', node.sup.map(mathToHtml).join('')));
    case 'msub': return wrap('msub', wrap('mrow', node.base.map(mathToHtml).join('')) + wrap('mrow', node.sub.map(mathToHtml).join('')));
    case 'msubsup': return wrap('msubsup', wrap('mrow', node.base.map(mathToHtml).join('')) + wrap('mrow', node.sub.map(mathToHtml).join('')) + wrap('mrow', node.sup.map(mathToHtml).join('')));
    case 'mover': return wrap('mover', wrap('mrow', node.base.map(mathToHtml).join('')) + wrap('mrow', node.over.map(mathToHtml).join('')), node.accent ? ' accent="true"' : '');
    case 'munder': return wrap('munder', wrap('mrow', node.base.map(mathToHtml).join('')) + wrap('mrow', node.under.map(mathToHtml).join('')), node.accentunder ? ' accentunder="true"' : '');
    case 'munderover': return wrap('munderover', wrap('mrow', node.base.map(mathToHtml).join('')) + wrap('mrow', node.under.map(mathToHtml).join('')) + wrap('mrow', node.over.map(mathToHtml).join('')));
    case 'mtable': {
      const rows = node.rows.map((row) => `<mtr>${row.map((cell) => `<mtd>${wrap('mrow', cell.map(mathToHtml).join(''))}</mtd>`).join('')}</mtr>`).join('');
      return `<math display="block"><mtable>${rows}</mtable></math>`;
    }
  }
}

function inlineHtml(nodes: MdInline[], display = false): string {
  return nodes.map((node) => {
    switch (node.type) {
      case 'text': return escapeHtml(node.text);
      case 'strong': return `<strong>${inlineHtml(node.children)}</strong>`;
      case 'em': return `<em>${inlineHtml(node.children)}</em>`;
      case 'del': return `<del>${inlineHtml(node.children)}</del>`;
      case 'code': return `<code>${escapeHtml(node.code)}</code>`;
      case 'link': {
        const href = sanitizeUrl(node.href);
        return href ? `<a href="${escapeHtml(href)}">${inlineHtml(node.children)}</a>` : inlineHtml(node.children);
      }
      case 'math': return `<math${display ? ' display="block"' : ''}>${mathToHtml({ kind: 'mrow', children: node.nodes })}</math>`;
      case 'break': return '<br />';
    }
  }).join('');
}

function blockHtml(block: MdBlock): string {
  switch (block.type) {
    case 'heading': return `<h${block.level}>${inlineHtml(block.children)}</h${block.level}>`;
    case 'paragraph': return `<p>${inlineHtml(block.children)}</p>`;
    case 'blockquote': return `<blockquote>${block.blocks.map(blockHtml).join('')}</blockquote>`;
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul';
      const start = block.ordered && block.start !== undefined && block.start !== 1 ? ` start="${block.start}"` : '';
      const items = block.items.map((item) => {
        const nested = item.blocks?.length ? item.blocks.map(blockHtml).join('') : '';
        return `<li>${item.checked === undefined ? '' : item.checked ? '☑ ' : '☐ '}${inlineHtml(item.children)}${nested}</li>`;
      }).join('');
      return `<${tag}${start}>${items}</${tag}>`;
    }
    case 'code': return `<pre><code>${escapeHtml(block.code)}</code></pre>`;
    case 'table': {
      const headers = block.headers.map((cell, i) => `<th${block.alignments[i] ? ` style="text-align:${block.alignments[i]}"` : ''}>${inlineHtml(cell)}</th>`).join('');
      const rows = block.rows.map((row) => `<tr>${row.map((cell, i) => `<td${block.alignments[i] ? ` style="text-align:${block.alignments[i]}"` : ''}>${inlineHtml(cell)}</td>`).join('')}</tr>`).join('');
      return `<table><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table>`;
    }
    case 'hr': return '<hr />';
    case 'math': return `<math display="block">${mathToHtml({ kind: 'mrow', children: block.nodes })}</math>`;
  }
}

export async function renderPrintableHtml(markdown: string, html: string, title: string): Promise<string> {
  let body: string;
  if (markdown.trim()) {
    body = parseMarkdown(markdown).map(blockHtml).join('\n');
  } else if (html.trim()) {
    const safe = sanitizeReadableHtml(html);
    body = safe.html.replace(/^<!doctype[^>]*>/i, '');
  } else {
    body = '';
  }
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm 20mm; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; color: #1f2328; font-family: "Noto Serif SC", "Source Han Serif SC", "Songti SC", "SimSun", "Microsoft YaHei", serif; font-size: 11pt; line-height: 1.75; }
  main { max-width: 174mm; margin: 0 auto; }
  h1, h2, h3, h4, h5, h6 { font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif; line-height: 1.35; margin: 1.2em 0 0.55em; page-break-after: avoid; break-after: avoid; }
  h1 { font-size: 21pt; margin-top: 0; } h2 { font-size: 16pt; border-bottom: 1px solid #d0d7de; padding-bottom: 0.25em; } h3 { font-size: 13pt; } h4 { font-size: 11.5pt; }
  p { margin: 0.55em 0; orphans: 3; widows: 3; }
  ul, ol { padding-left: 1.6em; margin: 0.55em 0; }
  li { margin: 0.25em 0; }
  blockquote { margin: 0.8em 0; padding: 0.5em 1em; border-left: 3px solid #8c959f; background: #f6f8fa; color: #444c56; }
  code { font-family: "Cascadia Mono", "Consolas", monospace; font-size: 0.92em; background: #f3f4f6; padding: 0.1em 0.3em; border-radius: 3px; }
  pre { background: #f6f8fa; border: 1px solid #e1e4e8; border-radius: 6px; padding: 0.8em 1em; overflow: hidden; white-space: pre-wrap; word-break: break-word; page-break-inside: avoid; }
  pre code { background: transparent; padding: 0; font-size: 9.5pt; }
  table { border-collapse: collapse; width: 100%; margin: 0.8em 0; font-size: 10pt; page-break-inside: auto; }
  tr { page-break-inside: avoid; }
  th, td { border: 1px solid #c8ced5; padding: 0.45em 0.6em; vertical-align: top; }
  th { background: #f1f3f5; font-weight: 600; }
  img { max-width: 100%; height: auto; }
  math { font-family: "Cambria Math", "STIX Two Math", serif; font-size: 1.05em; }
  math[display="block"] { display: block; margin: 0.7em 0; text-align: center; page-break-inside: avoid; }
  a { color: #0969da; text-decoration: none; }
  hr { border: 0; border-top: 1px solid #d0d7de; margin: 1.2em 0; }
  .print-title { display: none; }
</style>
</head>
<body><main>${body}</main></body>
</html>`;
}

export interface PdfExportResult { bytes: Uint8Array; engine: string; }

function toBytes(view: ArrayBuffer): Uint8Array {
  return new Uint8Array(view);
}

export async function exportPdfBytes(html: string, opts: { title: string; signal?: AbortSignal; timeoutMs?: number; }): Promise<PdfExportResult | null> {
  if (!isDesktopShell() && !token()) return null;
  let res: Response;
  try {
    res = await request('/file-tools/pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ html, title: opts.title }),
      signal: opts.signal ?? AbortSignal.timeout(opts.timeoutMs ?? 60000)
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'TimeoutError') throw new Error('PDF 生成超时，请稍后重试或减少文档长度');
    const message = err instanceof Error ? err.message : '';
    if (message.includes('未找到')) return null;
    if (!isDesktopShell()) return null;
    throw err;
  }
  const buffer = await res.arrayBuffer();
  const bytes = toBytes(buffer);
  if (bytes.byteLength < 5 || String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') {
    throw new Error('本地服务返回的不是有效 PDF');
  }
  return { bytes, engine: res.headers.get('X-LO-PDF-Engine') || 'edge' };
}