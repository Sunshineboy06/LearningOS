import { createArticle } from './articles';
import { db } from './db';
import { timelineChanged } from './events';
import { MAX_IMPORT_BYTES, MAX_IMPORT_LABEL } from './import/limits';
import { ImportError } from './import/errors';
import type {
  Article,
  ArticleKind,
  Block,
  ConvertOutput,
  ConvertTarget,
  MaterialPage,
  MaterialSourceType
} from './types';

const textEncoder = new TextEncoder();

export interface PrintablePdfPayload {
  title: string;
  markdown: string;
  blocks: Block[];
  pages?: Array<Omit<MaterialPage, 'articleId'>>;
}

export interface ConvertedDocument extends ConvertOutput {
  title: string;
  sourceFileName: string;
  sourceKind: ArticleKind;
  blocks: Block[];
  markdown: string;
  pages?: Array<Omit<MaterialPage, 'articleId'>>;
  printable?: PrintablePdfPayload;
}

export interface ImportConvertedOptions {
  spaceId?: string;
  sourceType?: MaterialSourceType;
}

function stripExtension(fileName: string): { baseName: string; extension: string } {
  const match = fileName.match(/\.([^.]+)$/);
  if (!match) return { baseName: fileName, extension: '' };
  const extension = match[1].toLowerCase();
  const baseName = fileName.slice(0, -(extension.length + 1)).trim() || fileName;
  return { baseName, extension };
}

function blocksToMarkdown(title: string | undefined, blocks: Block[]): string {
  const lines: string[] = [];
  const hasLeadingH1 = blocks[0]?.type === 'h1';
  if (title && !hasLeadingH1) {
    lines.push(`# ${title}`);
  }

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const text = block.text.trim();
    if (!text) continue;
    switch (block.type) {
      case 'h1':
        lines.push(`# ${text}`);
        break;
      case 'h2':
        lines.push(`## ${text}`);
        break;
      case 'h3':
        lines.push(`### ${text}`);
        break;
      case 'li':
        lines.push(`- ${text}`);
        break;
      case 'quote':
        lines.push(
          text
            .split('\n')
            .map((line) => `> ${line}`)
            .join('\n')
        );
        break;
      case 'pre':
        lines.push(`\`\`\`\n${block.text}\n\`\`\``);
        break;
      default:
        lines.push(text);
        break;
    }
  }

  return lines.join('\n\n');
}

async function readTextContent(file: File): Promise<string> {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new ImportError('parse', '无法读取文件，请重新选择后再试');
  }
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? 'utf-16be'
        : 'utf-8';
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes);
    if (!text.includes('\0')) return text;
  } catch {
    // Fall through to structured error.
  }
  throw new ImportError('parse', '无法识别文本编码，请另存为 UTF-8 后重试');
}

interface ExtractedSource {
  title: string;
  sourceKind: ArticleKind;
  markdown: string;
  blocks: Block[];
  pages?: Array<Omit<MaterialPage, 'articleId'>>;
}

async function extractSource(file: File): Promise<ExtractedSource> {
  if (file.size > MAX_IMPORT_BYTES) {
    throw new ImportError('too-large', `文件超过 ${MAX_IMPORT_LABEL}，请压缩或拆分后再转换`);
  }

  const { baseName, extension } = stripExtension(file.name);

  if (extension === 'pdf') {
    const { extractPdfWithAssets } = await import('./import/pdf');
    const extracted = await extractPdfWithAssets(file, { allowScanned: true });
    const title = extracted.article.title || baseName;
    const blocks = extracted.article.blocks;
    const pages = extracted.pages;
    const pageMarkdowns = pages
      .map((p) => {
        const inner = p.blocks?.length ? blocksToMarkdown(undefined, p.blocks) : p.text.trim();
        return inner ? `## Page ${p.page}\n\n${inner}` : '';
      })
      .filter(Boolean);
    const markdown =
      pageMarkdowns.length > 0
        ? `# ${title}\n\n${pageMarkdowns.join('\n\n---\n\n')}`
        : blocksToMarkdown(title, blocks);

    return {
      title,
      sourceKind: 'pdf',
      markdown,
      blocks,
      pages
    };
  }

  if (extension === 'docx' || extension === 'pptx' || extension === 'xlsx' || extension === 'csv') {
    const ooxml = await import('./ooxml');
    try {
      const parsed =
        extension === 'csv'
          ? ooxml.parseCsv(await readTextContent(file), baseName)
          : extension === 'docx'
            ? await ooxml.parseDocx(await file.arrayBuffer(), baseName)
            : extension === 'pptx'
              ? await ooxml.parsePptx(await file.arrayBuffer(), baseName)
              : await ooxml.parseXlsx(await file.arrayBuffer(), baseName);

      if (!parsed.blocks.length && !parsed.markdown.trim()) {
        throw new ImportError('empty', '文档中没有可转换的内容');
      }
      return {
        title: parsed.title || baseName,
        sourceKind: extension,
        markdown: parsed.markdown,
        blocks: parsed.blocks,
        pages: parsed.pages
      };
    } catch (error) {
      if (error instanceof ImportError) throw error;
      if (error instanceof ooxml.OoxmlSizeError) throw new ImportError('too-large', error.message);
      throw new ImportError('parse', `无法解析 ${extension.toUpperCase()} 文件，请检查文件是否损坏`);
    }
  }

  if (extension === 'html' || extension === 'htm') {
    const html = await readTextContent(file);
    const { extractHtml } = await import('./import/html');
    const extracted = await extractHtml(html, undefined, baseName);
    const title = extracted.title || baseName;
    return {
      title,
      sourceKind: 'web',
      markdown: blocksToMarkdown(title, extracted.blocks),
      blocks: extracted.blocks
    };
  }

  if (extension === 'md') {
    const mdText = await readTextContent(file);
    const { markdownToBlocks } = await import('./markdown');
    const blocks = markdownToBlocks(mdText).map((b) => ({
      type: b.type,
      text: b.type === 'pre' ? b.text : b.text.replace(/\s+/g, ' ').trim()
    }));
    if (blocks.length === 0) throw new ImportError('empty', 'Markdown 文件为空');
    const h1 = blocks.find((b) => b.type === 'h1')?.text;
    return {
      title: h1 || baseName,
      sourceKind: 'markdown',
      markdown: mdText.replace(/\r\n?/g, '\n').trim(),
      blocks
    };
  }

  if (extension === 'txt') {
    const text = await readTextContent(file);
    const paragraphs = text
      .replace(/\r\n?/g, '\n')
      .split(/\n\s*\n/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    if (paragraphs.length === 0) throw new ImportError('empty', '文本文件为空');
    const blocks: Block[] = paragraphs.map((p) => ({ type: 'p', text: p }));
    return {
      title: baseName,
      sourceKind: 'text',
      markdown: blocksToMarkdown(baseName, blocks),
      blocks
    };
  }

  throw new ImportError(
    'unsupported',
    '暂不支持转换此格式，请选择 PDF、DOCX、PPTX、XLSX、CSV、HTML、TXT 或 MD 文件'
  );
}

/**
 * Pure-frontend document converter (G2). Zero uploads, lazy-loads heavy parsers.
 * - `target === 'markdown'`: returns clean UTF-8 Markdown text, bytes, and blocks.
 * - `target === 'pdf'`: returns structured printable payload for client-side print/Save-as-PDF.
 */
export async function convertFile(
  file: File,
  target: ConvertTarget
): Promise<ConvertedDocument> {
  const extracted = await extractSource(file);
  const { baseName } = stripExtension(file.name);
  const now = Date.now();
  const encodedMarkdown = textEncoder.encode(extracted.markdown);

  let output: ConvertedDocument;
  if (target === 'markdown') {
    output = {
      target: 'markdown',
      fileName: `${baseName}.md`,
      mimeType: 'text/markdown;charset=utf-8',
      text: extracted.markdown,
      data: encodedMarkdown,
      ...(extracted.pages?.length ? { pageCount: extracted.pages.length } : {}),
      size: encodedMarkdown.byteLength,
      createdAt: now,
      title: extracted.title,
      sourceFileName: file.name,
      sourceKind: extracted.sourceKind,
      blocks: extracted.blocks,
      markdown: extracted.markdown,
      ...(extracted.pages?.length ? { pages: extracted.pages } : {})
    };
  } else {
    const estimatedPages = extracted.pages?.length ?? Math.max(1, Math.ceil(extracted.blocks.length / 18));
    output = {
      target: 'pdf',
      fileName: `${baseName}.pdf`,
      mimeType: 'application/pdf',
      text: extracted.markdown,
      pageCount: estimatedPages,
      size: encodedMarkdown.byteLength,
      createdAt: now,
      title: extracted.title,
      sourceFileName: file.name,
      sourceKind: extracted.sourceKind,
      blocks: extracted.blocks,
      markdown: extracted.markdown,
      ...(extracted.pages?.length ? { pages: extracted.pages } : {}),
      printable: {
        title: extracted.title,
        markdown: extracted.markdown,
        blocks: extracted.blocks,
        ...(extracted.pages?.length ? { pages: extracted.pages } : {})
      }
    };
  }

  try {
    await db.timelineEvents.add({
      id: crypto.randomUUID(),
      type: 'document_converted',
      title: `文档转换：${file.name} → ${target.toUpperCase()}`,
      meta: { target, sourceKind: extracted.sourceKind, size: output.size },
      createdAt: now
    });
    timelineChanged.emit();
  } catch {
    // Timeline logging failure should not block conversion result.
  }

  return output;
}

/** One-click import of a converted document directly into the Learning OS library. */
export async function importConvertedToLibrary(
  output: ConvertedDocument | ConvertOutput,
  opts: ImportConvertedOptions = {}
): Promise<Article> {
  const rich = output as Partial<ConvertedDocument>;
  const markdown = rich.markdown ?? output.text ?? '';
  let blocks: Block[] = rich.blocks ? [...rich.blocks] : [];

  if (blocks.length === 0 && markdown.trim()) {
    const { markdownToBlocks } = await import('./markdown');
    blocks = markdownToBlocks(markdown).map((b) => ({
      type: b.type,
      text: b.type === 'pre' ? b.text : b.text.replace(/\s+/g, ' ').trim()
    }));
  }

  if (blocks.length === 0 && !markdown.trim()) {
    throw new ImportError('empty', '转换结果为空，无法入库');
  }

  const { baseName } = stripExtension(output.fileName);
  const title = rich.title?.trim() || baseName || 'Converted Document';
  const pages = rich.pages;

  const article = await createArticle(
    {
      title,
      kind: 'markdown',
      source: rich.sourceFileName || output.fileName,
      blocks,
      rawMarkdown: markdown,
      studyStatus: 'not_started',
      ...(pages?.length ? { pageCount: pages.length, lastPage: 1 } : {}),
      ...(opts.spaceId ? { spaceId: opts.spaceId } : {}),
      ...(opts.sourceType ? { sourceType: opts.sourceType } : {})
    },
    pages?.length ? { pages } : undefined
  );

  try {
    await db.timelineEvents.add({
      id: crypto.randomUUID(),
      type: 'material_import',
      title: `转换入库：《${article.title}》`,
      ...(article.spaceId ? { spaceId: article.spaceId } : {}),
      articleId: article.id,
      entityId: article.id,
      meta: { kind: article.kind, fromConvert: true },
      createdAt: Date.now()
    });
    timelineChanged.emit();
  } catch {
    // Non-critical timeline log.
  }

  return article;
}
