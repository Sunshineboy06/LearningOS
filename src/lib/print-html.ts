import { latexToMathNodes, parseMarkdown, sanitizeUrl, splitMathSegments, type MathNode, type MdBlock, type MdInline } from './markdown';
import { sanitizeReadableHtml, type HtmlNode } from './html-reader';
import { polishHtmlAst } from './document-polish';
import { DIAGRAM_FENCE, parseDiagramSpec } from './diagram';
import { SCENE3D_FENCE, parseScene3DSpec } from './scene3d';
import { VISUAL_FENCE, renderVisualStaticHtml } from './visual/sandbox';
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
      const lang = block.lang.trim().toLowerCase();
      if (lang === VISUAL_FENCE || lang === 'lo_visual' || lang === 'lo-widget' || lang === 'lo-interactive') {
        return renderVisualStaticHtml(block.code);
      }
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
  const compactCover = headings.length < 3 && markdown.length < 1400;
  const cover = `<header class="lo-cover${compactCover ? ' is-compact' : ''}"><h1 class="lo-cover-title">${escapeHtml(title)}</h1><p class="lo-cover-meta">Learning OS · ${escapeHtml(date)}</p></header>`;
  const toc = tocWanted
    ? `<nav class="lo-toc"><div class="lo-toc-title">目录</div><ol>${headings.map((entry, index) =>
      `<li class="lo-toc-l${entry.level}"><a href="#doc-sec-${index + 1}">${escapeHtml(entry.text)}</a></li>`).join('')}</ol></nav>`
    : '';
  return `<article class="lo-doc">${cover}${toc}${bodyBlocks.map((block) => blockHtml(block, headingIds)).join('\n')}</article>`;
}

const DOC_STYLES = `
  @page {
    size: A4;
    margin: 18mm 16mm 20mm;
    @bottom-center {
      content: counter(page) " / " counter(pages);
      font-family: "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
      font-size: 8.5pt;
      color: #6a7a90;
    }
  }
  @page :first {
    @bottom-center { content: none; }
  }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body {
    margin: 0;
    color: #1b2230;
    background: #ffffff;
    font-family: "Literata", "Noto Serif SC", "Source Han Serif SC", "Songti SC", Georgia, serif;
    font-size: 10.75pt;
    line-height: 1.78;
    font-feature-settings: "kern" 1, "liga" 1;
  }
  main { max-width: 176mm; margin: 0 auto; }
  @media screen {
    body {
      background: #eef3f8;
      padding: 28px 18px 48px;
      font-size: 15.5px;
    }
    main {
      max-width: 820px;
      background: #ffffff;
      border: 1px solid #d7e2ee;
      border-radius: 16px;
      padding: 40px 48px 52px;
      box-shadow: 0 12px 36px rgba(19, 57, 106, 0.08);
    }
  }
  h1, h2, h3, h4, h5, h6 {
    font-family: "Nunito", "Instrument Sans", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
    line-height: 1.35;
    color: #122847;
    margin: 1.35em 0 0.55em;
    page-break-after: avoid;
    break-after: avoid;
  }
  h1 { font-size: 20pt; margin-top: 0; letter-spacing: -0.01em; }
  h2 {
    font-size: 14.5pt;
    padding-bottom: 0.3em;
    border-bottom: 1.5px solid #dce6f2;
    margin-top: 1.6em;
  }
  h3 { font-size: 12pt; color: #1b3d6d; margin-top: 1.25em; }
  h4 { font-size: 11pt; color: #2b486b; }
  p { margin: 0.58em 0; orphans: 3; widows: 3; }
  li { orphans: 3; widows: 3; margin: 0.28em 0; }
  ul, ol { padding-left: 1.55em; margin: 0.58em 0; }
  strong { color: #10243e; font-weight: 700; }
  blockquote {
    margin: 0.85em 0;
    padding: 0.65em 1.05em;
    border-left: 3.5px solid #8fa3bc;
    background: #f6f9fc;
    color: #3d4c61;
    border-radius: 0 8px 8px 0;
  }
  blockquote > :first-child { margin-top: 0; }
  blockquote > :last-child { margin-bottom: 0; }
  code {
    font-family: "JetBrains Mono", "Cascadia Mono", Consolas, monospace;
    font-size: 0.88em;
    background: #f1f5f9;
    color: #1e3a5f;
    padding: 0.12em 0.36em;
    border-radius: 4px;
  }
  pre {
    background: #f6f8fb;
    border: 1px solid #dde6f0;
    border-radius: 8px;
    padding: 0.85em 1.05em;
    overflow-x: auto;
    white-space: pre-wrap;
    word-break: break-word;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  pre code { background: transparent; color: inherit; padding: 0; font-size: 9.2pt; }
  /* Three-line academic table style */
  table {
    border-collapse: collapse;
    width: 100%;
    margin: 0.95em 0;
    font-size: 9.8pt;
    font-family: "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
    border-top: 1.8px solid #13396a;
    border-bottom: 1.5px solid #13396a;
    page-break-inside: auto;
  }
  thead { display: table-header-group; }
  tfoot { display: table-footer-group; }
  tr { page-break-inside: avoid; break-inside: avoid; }
  th, td {
    border-bottom: 1px solid #e2e9f1;
    padding: 0.5em 0.7em;
    vertical-align: top;
    text-align: left;
  }
  th {
    background: #f3f7fc;
    color: #13396a;
    font-weight: 700;
    border-bottom: 1.2px solid #b8cae0;
  }
  tbody tr:nth-child(even) td { background: #fafcfe; }
  img { max-width: 100%; height: auto; border-radius: 6px; }
  figure { margin: 1em 0; break-inside: avoid; page-break-inside: avoid; }
  figcaption { margin-top: 0.45em; font-size: 0.88em; color: #5b6d85; text-align: center; }
  .lo-figure {
    margin: 1em 0;
    padding: 3.5mm;
    border: 1px solid #dce5f0;
    border-radius: 10px;
    background: #ffffff;
  }
  .lo-figure-grid { display: grid; grid-template-columns: 1fr; gap: 3.5mm; align-items: start; }
  .lo-figure-grid.is-multi { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .lo-figure-grid.is-scene3d .lo-figure-panel:first-child { grid-column: 1 / -1; }
  .lo-figure-panel { min-width: 0; }
  .lo-figure-panel svg { display: block; width: 100%; height: auto; max-width: 100%; }
  .lo-figure-step { margin-top: 2mm; text-align: center; font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif; font-size: 0.84em; color: #526075; }
  .lo-figure figcaption { margin-top: 2.5mm; font-size: 0.88em; color: #526075; text-align: center; }
  .lo-figure-error { margin: 0.7em 0; padding: 2.5mm 3.5mm; border: 1px dashed #c0392b; border-radius: 6px; font-size: 0.87em; color: #9f2a1f; background: #fff7f6; }
  math { font-family: "Cambria Math", "Latin Modern Math", "STIX Two Math", serif; font-size: 1.05em; }
  math[display="block"] {
    display: block;
    margin: 0.85em 0;
    padding: 0.55em 0.9em;
    text-align: center;
    background: #f8fafd;
    border: 1px solid #e4ecf5;
    border-radius: 8px;
    page-break-inside: avoid;
    break-inside: avoid;
  }
  a { color: #1e57a8; text-decoration: none; }
  hr { border: 0; border-top: 1px solid #dce5f0; margin: 1.4em 0; }
  details {
    margin: 0.85em 0;
    padding: 0.6em 0.95em;
    border: 1px solid #dbe5f0;
    border-radius: 8px;
    background: #f9fbfd;
    break-inside: avoid;
  }
  summary {
    cursor: pointer;
    font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
    font-weight: 600;
    color: #13396a;
  }
  @media print {
    details > :not(summary) { display: block !important; }
  }
  .print-title { display: none; }
  /* Editorial cover & compact header */
  .lo-cover {
    text-align: left;
    padding: 12mm 8mm 8mm;
    border-left: 4px solid #13396a;
    border-bottom: 1px solid #d5e0ec;
    background: linear-gradient(135deg, #f5f9ff 0%, #ffffff 70%);
    border-radius: 0 10px 10px 0;
    margin-bottom: 8mm;
    break-after: avoid;
  }
  .lo-cover.is-compact {
    padding: 5mm 6mm 4.5mm;
    margin-bottom: 5mm;
  }
  .lo-cover-title {
    font-family: "Nunito", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
    font-size: 22pt;
    font-weight: 800;
    line-height: 1.28;
    margin: 0 0 3.5mm;
    color: #102a4e;
    border: 0;
    padding: 0;
  }
  .lo-cover.is-compact .lo-cover-title { font-size: 17.5pt; margin-bottom: 2mm; }
  .lo-cover-sub { font-size: 11.5pt; color: #46556b; margin: 0.25em 0; }
  .lo-cover-meta, .lo-meta-bar {
    font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
    font-size: 9.2pt;
    color: #5f7189;
    letter-spacing: 0.03em;
    margin: 0.6em 0 0;
  }
  .lo-toc {
    margin: 0 0 8mm;
    padding: 4.5mm 6mm;
    background: #f6f9fd;
    border: 1px solid #d7e3f0;
    border-radius: 10px;
    break-inside: avoid;
  }
  .lo-toc-title {
    font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
    font-weight: 700;
    font-size: 10.5pt;
    color: #13396a;
    letter-spacing: 0.06em;
    margin-bottom: 0.45em;
  }
  .lo-toc ol { list-style: none; padding: 0; margin: 0; column-count: 2; column-gap: 9mm; }
  .lo-toc li { margin: 0.24em 0; break-inside: avoid; font-size: 9.8pt; }
  .lo-toc a { color: #1b2230; border-bottom: 1px dotted #b4c6dc; }
  .lo-toc-l1 { font-weight: 700; }
  .lo-toc-l3 { padding-left: 1em; font-size: 9.2pt; color: #4a5b73; }
  .lo-section { margin: 0 0 7mm; }
  /* Semantic callouts with crisp eyebrow labels */
  .lo-callout {
    position: relative;
    margin: 0.9em 0;
    padding: 0.7em 1.05em;
    border-left: 3.5px solid #2b7fff;
    border-top: 1px solid #e6eef8;
    border-right: 1px solid #e6eef8;
    border-bottom: 1px solid #e6eef8;
    background: #f5f9ff;
    border-radius: 0 9px 9px 0;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .lo-callout::before {
    display: block;
    font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
    font-size: 8.2pt;
    font-weight: 700;
    letter-spacing: 0.06em;
    margin-bottom: 0.3em;
    color: #1e57a8;
  }
  .lo-callout > :first-child { margin-top: 0; }
  .lo-callout > :last-child { margin-bottom: 0; }
  .lo-callout.is-key { border-left-color: #c88719; border-color: #f3e3be; border-left-width: 3.5px; background: #fffbf0; }
  .lo-callout.is-key::before { content: "核心重点"; color: #9c6509; }
  .lo-callout.is-definition { border-left-color: #1e57a8; border-color: #d6e4f7; border-left-width: 3.5px; background: #f3f8ff; }
  .lo-callout.is-definition::before { content: "定义"; color: #13396a; }
  .lo-callout.is-note { border-left-color: #3b82f6; border-color: #dbeafe; border-left-width: 3.5px; background: #f6faff; }
  .lo-callout.is-note::before { content: "说明"; color: #1d4ed8; }
  .lo-callout.is-tip { border-left-color: #257d64; border-color: #cdebe0; border-left-width: 3.5px; background: #f0faf6; }
  .lo-callout.is-tip::before { content: "方法提示"; color: #1a634e; }
  .lo-callout.is-warn { border-left-color: #b45309; border-color: #f5dec0; border-left-width: 3.5px; background: #fff8ee; }
  .lo-callout.is-warn::before { content: "条件警示"; color: #9a3f07; }
  .lo-callout.is-mistake { border-left-color: #c0392b; border-color: #f3d2ce; border-left-width: 3.5px; background: #fff5f4; }
  .lo-callout.is-mistake::before { content: "易错诊断"; color: #9f2519; }
  .lo-callout.is-extra { border-left-color: #6b4fa0; border-color: #e3dbf4; border-left-width: 3.5px; background: #f8f6fd; }
  .lo-callout.is-extra::before { content: "拓展选学"; color: #543b85; }
  .lo-callout.is-example { border-left-color: #5a4a9a; border-color: #e1dbf3; border-left-width: 3.5px; background: #f8f7fd; }
  .lo-callout.is-example::before { content: "典型例题"; color: #473680; }
  .lo-callout.is-question { border-left-color: #64748b; border-color: #e2e8f0; border-left-width: 3.5px; background: #f8fafc; }
  .lo-callout.is-question::before { content: "题目"; color: #334155; }
  .lo-callout.is-answer { border-left-color: #257d64; border-color: #cfece1; border-left-width: 3.5px; background: #f2faf6; }
  .lo-callout.is-answer::before { content: "参考解析"; color: #17604b; }
  .lo-callout.is-summary { border-left-color: #13396a; border-color: #d2e0f0; border-left-width: 3.5px; background: #f2f6fc; }
  .lo-callout.is-summary::before { content: "小结"; color: #13396a; }
  .lo-theorem {
    margin: 0.95em 0;
    padding: 0.75em 1.05em;
    border: 1px solid #cbdcf0;
    border-top: 3px solid #13396a;
    border-radius: 8px;
    background: #f8fbff;
    break-inside: avoid;
  }
  .lo-grid, .lo-compare { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4mm; margin: 0.9em 0; }
  .lo-card {
    border: 1px solid #d7e3f0;
    border-radius: 9px;
    padding: 3.5mm 4.5mm;
    background: #ffffff;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .lo-card-title {
    font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
    font-weight: 700;
    font-size: 10.2pt;
    color: #13396a;
    margin-bottom: 0.35em;
  }
  .lo-goals { padding-left: 1.35em; }
  .lo-steps { counter-reset: lo-step; list-style: none; padding-left: 0; }
  .lo-steps > li { position: relative; padding-left: 2em; margin: 0.5em 0; }
  .lo-steps > li::before {
    counter-increment: lo-step;
    content: counter(lo-step);
    position: absolute;
    left: 0;
    top: 0.15em;
    width: 1.45em;
    height: 1.45em;
    border-radius: 99px;
    background: #e6f0fe;
    color: #13396a;
    font-family: "Noto Sans SC", sans-serif;
    font-size: 0.8em;
    font-weight: 700;
    line-height: 1.45em;
    text-align: center;
  }
  .lo-tag, .lo-badge {
    display: inline-block;
    padding: 0.08em 0.52em;
    border-radius: 99px;
    font-family: "Noto Sans SC", "Microsoft YaHei", sans-serif;
    font-size: 0.78em;
    font-weight: 600;
    background: #e9f2fe;
    color: #164c96;
    border: 1px solid #c6dcfa;
    vertical-align: middle;
  }
  .lo-muted { color: #64748b; }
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
    const polished = polishHtmlAst(safe.nodes);
    body = htmlNodesHtml(polished);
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
