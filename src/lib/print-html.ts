import { latexToMathNodes, parseMarkdown, sanitizeUrl, splitMathSegments, type MathNode, type MdBlock, type MdInline } from './markdown';
import { sanitizeReadableHtml, type HtmlNode } from './html-reader';
import { DIAGRAM_FENCE, parseDiagramSpec } from './diagram';
import { SCENE3D_FENCE, parseScene3DSpec } from './scene3d';
import { renderDiagramStaticFigure, renderScene3DStaticFigure, renderStatementFigure } from './diagram-static';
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

function plainInline(nodes: MdInline[]): string {
  return nodes.map((node) => {
    if (node.type === 'text') return node.text;
    if (node.type === 'code') return node.code;
    if (node.type === 'math') return node.raw;
    if (node.type === 'break') return ' ';
    return 'children' in node ? plainInline(node.children) : '';
  }).join('');
}

function blockHtml(block: MdBlock, headingIds?: Map<MdBlock, string>): string {
  switch (block.type) {
    case 'heading': {
      const id = headingIds?.get(block);
      return `<h${block.level}${id ? ` id="${id}"` : ''}>${inlineHtml(block.children)}</h${block.level}>`;
    }
    case 'paragraph': return `<p>${inlineHtml(block.children)}</p>`;
    case 'blockquote': {
      const cls = block.alert ? `lo-callout is-${block.alert}` : '';
      return `<blockquote${cls ? ` class="${cls}"` : ''}>${block.blocks.map((inner) => blockHtml(inner, headingIds)).join('')}</blockquote>`;
    }
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul';
      const start = block.ordered && block.start !== undefined && block.start !== 1 ? ` start="${block.start}"` : '';
      const items = block.items.map((item) => {
        const nested = item.blocks?.length ? item.blocks.map((inner) => blockHtml(inner, headingIds)).join('') : '';
        return `<li>${item.checked === undefined ? '' : item.checked ? '☑ ' : '☐ '}${inlineHtml(item.children)}${nested}</li>`;
      }).join('');
      return `<${tag}${start}>${items}</${tag}>`;
    }
    case 'code': {
      if (block.lang === DIAGRAM_FENCE) {
        const parsed = parseDiagramSpec(block.code);
        return parsed.ok ? renderDiagramStaticFigure(parsed.spec) : `<div class="lo-figure-error" role="note">图形数据无效：${escapeHtml(parsed.error)}</div>`;
      }
      if (block.lang === SCENE3D_FENCE) {
        const parsed = parseScene3DSpec(block.code);
        return parsed.ok ? renderScene3DStaticFigure(parsed.spec) : `<div class="lo-figure-error" role="note">三维图形数据无效：${escapeHtml(parsed.error)}</div>`;
      }
      return `<pre><code>${escapeHtml(block.code)}</code></pre>`;
    }
    case 'table': {
      const headers = block.headers.map((cell, i) => `<th${block.alignments[i] ? ` style="text-align:${block.alignments[i]}"` : ''}>${inlineHtml(cell)}</th>`).join('');
      const rows = block.rows.map((row) => `<tr>${row.map((cell, i) => `<td${block.alignments[i] ? ` style="text-align:${block.alignments[i]}"` : ''}>${inlineHtml(cell)}</td>`).join('')}</tr>`).join('');
      return `<table><thead><tr>${headers}</tr></thead><tbody>${rows}</tbody></table>`;
    }
    case 'hr': return '<hr />';
    case 'math': return `<math display="block">${mathToHtml({ kind: 'mrow', children: block.nodes })}</math>`;
  }
}

const VOID_HTML_TAGS = new Set(['br', 'hr', 'img']);
const escapeAttr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Serializes sanitized HTML nodes for PDF while turning `$...$` / `$$...$$` text into MathML. */
function htmlNodesHtml(nodes: HtmlNode[]): string {
  const out: string[] = [];
  const write = (list: HtmlNode[]) => {
    for (const node of list) {
      if (node.kind === 'text') {
        for (const segment of splitMathSegments(node.text)) {
          if (segment.type === 'text') {
            out.push(escapeHtml(segment.text ?? ''));
          } else {
            const inner = mathToHtml({ kind: 'mrow', children: latexToMathNodes(segment.math ?? '') });
            out.push(segment.display ? `<math display="block">${inner}</math>` : `<math display="inline">${inner}</math>`);
          }
        }
        continue;
      }
      if (node.tag === 'figure') {
        if (typeof node.attrs['data-lo-diagram'] === 'string') {
          out.push(renderStatementFigure('diagram', node.attrs['data-lo-diagram']));
          continue;
        }
        if (typeof node.attrs['data-lo-scene3d'] === 'string') {
          out.push(renderStatementFigure('scene3d', node.attrs['data-lo-scene3d']));
          continue;
        }
      }
      const attrs = Object.entries(node.attrs)
        .filter(([key]) => key !== 'remoteBlocked')
        .map(([key, value]) => value === true ? key : `${key}="${escapeAttr(String(value))}"`)
        .join(' ');
      out.push(`<${node.tag}${attrs ? ' ' + attrs : ''}>`);
      if (!VOID_HTML_TAGS.has(node.tag)) {
        write(node.children);
        out.push(`</${node.tag}>`);
      }
    }
  };
  write(nodes);
  return out.join('');
}

function headingEntries(blocks: MdBlock[]): Array<{ block: MdBlock; level: number; text: string }> {
  const entries: Array<{ block: MdBlock; level: number; text: string }> = [];
  for (const block of blocks) {
    if (block.type !== 'heading') continue;
    if (block.level > 3) continue;
    const text = plainInline(block.children).replace(/\s+/g, ' ').trim();
    if (text) entries.push({ block, level: block.level, text });
  }
  return entries;
}

function markdownBody(markdown: string, title: string): string {
  const blocks = parseMarkdown(markdown);
  const firstHeading = blocks[0]?.type === 'heading' && blocks[0].level === 1 ? plainInline(blocks[0].children).trim() : '';
  const bodyBlocks = firstHeading && firstHeading === title.trim() ? blocks.slice(1) : blocks;
  const headings = headingEntries(bodyBlocks);
  const headingIds = new Map<MdBlock, string>();
  const tocWanted = headings.length >= 4;
  headings.forEach((entry, index) => {
    if (entry.level <= 2 || tocWanted) headingIds.set(entry.block, `doc-sec-${index + 1}`);
  });
  const date = new Date().toLocaleDateString('zh-CN');
  const cover = `<header class="lo-cover"><h1 class="lo-cover-title">${escapeHtml(title)}</h1><p class="lo-cover-meta">Learning OS · ${escapeHtml(date)}</p></header>`;
  const toc = tocWanted
    ? `<nav class="lo-toc"><div class="lo-toc-title">目录</div><ol>${headings.map((entry, index) =>
      `<li class="lo-toc-l${entry.level}"><a href="#doc-sec-${index + 1}">${escapeHtml(entry.text)}</a></li>`).join('')}</ol></nav>`
    : '';
  return `${cover}${toc}${bodyBlocks.map((block) => blockHtml(block, headingIds)).join('\n')}`;
}

const DOC_STYLES = `
  @page { size: A4; margin: 18mm 16mm 20mm; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; color: #1f2328; font-family: "Noto Serif SC", "Source Han Serif SC", "Songti SC", "SimSun", "Microsoft YaHei", serif; font-size: 11pt; line-height: 1.75; }
  main { max-width: 174mm; margin: 0 auto; }
  h1, h2, h3, h4, h5, h6 { font-family: "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif; line-height: 1.35; margin: 1.2em 0 0.55em; page-break-after: avoid; break-after: avoid; }
  h1 { font-size: 21pt; margin-top: 0; } h2 { font-size: 16pt; border-bottom: 1px solid #d0d7de; padding-bottom: 0.25em; } h3 { font-size: 13pt; } h4 { font-size: 11.5pt; }
  p { margin: 0.55em 0; orphans: 3; widows: 3; }
  li { orphans: 3; widows: 3; }
  ul, ol { padding-left: 1.6em; margin: 0.55em 0; }
  li { margin: 0.25em 0; }
  blockquote { margin: 0.8em 0; padding: 0.5em 1em; border-left: 3px solid #8c959f; background: #f6f8fa; color: #444c56; }
  blockquote > :first-child { margin-top: 0; } blockquote > :last-child { margin-bottom: 0; }
  code { font-family: "Cascadia Mono", "Consolas", monospace; font-size: 0.92em; background: #f3f4f6; padding: 0.1em 0.3em; border-radius: 3px; }
  pre { background: #f6f8fa; border: 1px solid #e1e4e8; border-radius: 6px; padding: 0.8em 1em; overflow: hidden; white-space: pre-wrap; word-break: break-word; page-break-inside: avoid; break-inside: avoid; }
  pre code { background: transparent; padding: 0; font-size: 9.5pt; }
  table { border-collapse: collapse; width: 100%; margin: 0.8em 0; font-size: 10pt; page-break-inside: auto; }
  thead { display: table-header-group; }
  tfoot { display: table-footer-group; }
  tr { page-break-inside: avoid; break-inside: avoid; }
  th, td { border: 1px solid #c8ced5; padding: 0.45em 0.6em; vertical-align: top; }
  th { background: #f1f3f5; font-weight: 600; }
  img { max-width: 100%; height: auto; }
  figure { margin: 1em 0; break-inside: avoid; page-break-inside: avoid; }
  figcaption { margin-top: 0.4em; font-size: 0.88em; color: #6a7a90; text-align: center; }
  .lo-figure { margin: 0.9em 0; padding: 3mm; border: 1px solid #dce4ec; border-radius: 8px; background: #fff; }
  .lo-figure-grid { display: grid; grid-template-columns: 1fr; gap: 3mm; align-items: start; }
  .lo-figure-grid.is-multi { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .lo-figure-grid.is-scene3d .lo-figure-panel:first-child { grid-column: 1 / -1; }
  .lo-figure-panel { min-width: 0; }
  .lo-figure-panel svg { display: block; width: 100%; height: auto; max-width: 100%; }
  .lo-figure-step { margin-top: 2mm; text-align: center; font-family: "Microsoft YaHei", "PingFang SC", sans-serif; font-size: 0.84em; color: #526075; }
  .lo-figure figcaption { margin-top: 2.5mm; font-size: 0.88em; color: #526075; text-align: center; }
  .lo-figure-error { margin: 0.7em 0; padding: 2.5mm 3.5mm; border: 1px dashed #c0392b; border-radius: 6px; font-size: 0.87em; color: #9f2a1f; background: #fff7f6; }
  math { font-family: "Cambria Math", "STIX Two Math", serif; font-size: 1.05em; }
  math[display="block"] { display: block; margin: 0.7em 0; text-align: center; page-break-inside: avoid; break-inside: avoid; }
  a { color: #0969da; text-decoration: none; }
  hr { border: 0; border-top: 1px solid #d0d7de; margin: 1.2em 0; }
  .print-title { display: none; }
  .lo-cover { text-align: center; padding: 24mm 0 10mm; border-bottom: 2px solid #1e57a8; margin-bottom: 9mm; break-after: avoid; }
  .lo-cover-title { font-family: "Microsoft YaHei", "PingFang SC", sans-serif; font-size: 26pt; line-height: 1.3; margin: 0 0 5mm; color: #13396a; border: 0; padding: 0; }
  .lo-cover-sub { font-size: 13pt; color: #46556b; margin: 0.4em 0; }
  .lo-cover-meta { font-family: "Microsoft YaHei", "PingFang SC", sans-serif; font-size: 10pt; color: #6a7a90; letter-spacing: 0.04em; margin: 0.8em 0 0; }
  .lo-toc { margin: 0 0 9mm; padding: 5mm 6mm; background: #f5f8fc; border: 1px solid #d5e0ec; border-radius: 8px; break-inside: avoid; }
  .lo-toc-title { font-family: "Microsoft YaHei", "PingFang SC", sans-serif; font-weight: 700; font-size: 12pt; color: #13396a; margin-bottom: 0.4em; }
  .lo-toc ol { list-style: none; padding: 0; margin: 0; column-count: 2; column-gap: 10mm; }
  .lo-toc li { margin: 0.28em 0; break-inside: avoid; }
  .lo-toc a { color: #1b2230; border-bottom: 1px dotted #b4c6dc; }
  .lo-toc-l1 { font-weight: 700; }
  .lo-toc-l3 { padding-left: 1.1em; font-size: 10pt; }
  .lo-section { margin: 0 0 7mm; }
  .lo-callout { margin: 0.9em 0; padding: 0.65em 1em; border-left: 4px solid #2b7fff; background: #f0f6ff; border-radius: 0 8px 8px 0; break-inside: avoid; page-break-inside: avoid; }
  .lo-callout.is-key { border-left-color: #d99a1e; background: #fff8e6; }
  .lo-callout.is-definition { border-left-color: #2b7fff; background: #f0f6ff; }
  .lo-callout.is-note { border-left-color: #2b7fff; background: #f0f6ff; }
  .lo-callout.is-tip { border-left-color: #257d64; background: #e9f6f1; }
  .lo-callout.is-warn { border-left-color: #b45309; background: #fff4e5; }
  .lo-callout.is-mistake { border-left-color: #c0392b; background: #fbecea; }
  .lo-callout.is-extra { border-left-color: #5a4a9a; background: #f3f1fb; }
  .lo-callout.is-example { border-left-color: #5a4a9a; background: #f3f1fb; }
  .lo-callout.is-question { border-left-color: #7c8a9c; background: #f8fafc; }
  .lo-callout.is-answer { border-left-color: #257d64; background: #eef8f4; }
  .lo-callout.is-summary { border-left-color: #13396a; background: #eef4fc; }
  .lo-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4mm; margin: 0.9em 0; }
  .lo-card { border: 1px solid #d5e0ec; border-radius: 8px; padding: 3mm 4mm; background: #fff; break-inside: avoid; page-break-inside: avoid; }
  .lo-card-title { font-family: "Microsoft YaHei", "PingFang SC", sans-serif; font-weight: 700; color: #13396a; margin-bottom: 0.3em; }
  .lo-goals { padding-left: 1.35em; }
  .lo-steps > li { margin: 0.42em 0; }
  .lo-tag { display: inline-block; padding: 0.08em 0.5em; border-radius: 99px; font-family: "Microsoft YaHei", "PingFang SC", sans-serif; font-size: 0.8em; background: #e6f0fe; color: #1e57a8; border: 1px solid #c5ddff; }
  .lo-muted { color: #6a7a90; }
  .lo-page-break { break-after: page; page-break-after: always; }
  .lo-screen-only { display: none !important; }
  .lo-print-only { display: revert !important; }
`;

export async function renderPrintableHtml(markdown: string, html: string, title: string): Promise<string> {
  let body: string;
  if (markdown.trim()) {
    body = markdownBody(markdown, title);
  } else if (html.trim()) {
    const safe = sanitizeReadableHtml(html);
    body = htmlNodesHtml(safe.nodes);
  } else {
    body = '';
  }
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>${DOC_STYLES}</style>
</head>
<body><main class="print-root">${body}</main></body>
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
