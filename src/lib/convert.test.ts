import { deflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { getArticle, getArticlePages } from './articles';
import { convertFile, importConvertedToLibrary } from './convert';
import { db } from './db';

const enc = new TextEncoder();

function buildZip(entries: Array<{ name: string; content: string }>): ArrayBuffer {
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const item of entries) {
    const nameBytes = enc.encode(item.name);
    const raw = enc.encode(item.content);
    const compressed = new Uint8Array(deflateRawSync(raw));

    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(18, compressed.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lfh.set(nameBytes, 30);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(20, compressed.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    localParts.push(lfh, compressed);
    cdParts.push(cdh);
    offset += lfh.length + compressed.length;
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const p of cdParts) cdSize += p.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);

  const out = new Uint8Array(cdOffset + cdSize + eocd.length);
  let cursor = 0;
  for (const p of [...localParts, ...cdParts, eocd]) {
    out.set(p, cursor);
    cursor += p.length;
  }
  return out.buffer;
}

afterEach(async () => {
  await Promise.all([
    db.articles.clear(),
    db.articleSummaries.clear(),
    db.materialPages.clear(),
    db.timelineEvents.clear()
  ]);
});

describe('convert.ts (G2 document conversion)', () => {
  it('converts DOCX, PPTX, CSV, HTML, and TXT to Markdown and imports converted output into library', async () => {
    const docxZip = buildZip([
      {
        name: 'word/document.xml',
        content:
          '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
          '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Quantum Basics</w:t></w:r></w:p>' +
          '<w:p><w:r><w:t>Superposition enables parallel amplitude interference.</w:t></w:r></w:p></w:body></w:document>'
      }
    ]);
    const mdOut = await convertFile(new File([docxZip], 'quantum.docx'), 'markdown');
    expect(mdOut.target).toBe('markdown');
    expect(mdOut.fileName).toBe('quantum.md');
    expect(mdOut.mimeType).toContain('text/markdown');
    expect(mdOut.text).toContain('# Quantum Basics');
    expect(mdOut.size).toBeGreaterThan(0);
    expect(mdOut.blocks).toHaveLength(2);

    const pptxZip = buildZip([
      {
        name: 'ppt/slides/slide1.xml',
        content:
          '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree>' +
          '<p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Slide One</a:t></a:r></a:p></p:txBody></p:sp>' +
          '</p:spTree></p:cSld></p:sld>'
      },
      {
        name: 'ppt/slides/slide2.xml',
        content:
          '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree>' +
          '<p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>Slide Two</a:t></a:r></a:p></p:txBody></p:sp>' +
          '</p:spTree></p:cSld></p:sld>'
      }
    ]);
    const pptOut = await convertFile(new File([pptxZip], 'slides.pptx'), 'markdown');
    expect(pptOut.pageCount).toBe(2);
    expect(pptOut.markdown).toContain('---');

    const imported = await importConvertedToLibrary(pptOut, {
      spaceId: 'space-physics',
      sourceType: 'slides'
    });
    expect(imported).toMatchObject({
      title: 'Slide One',
      kind: 'markdown',
      spaceId: 'space-physics',
      sourceType: 'slides',
      pageCount: 2
    });
    expect(await getArticle(imported.id)).toBeDefined();
    expect(await getArticlePages(imported.id)).toHaveLength(2);

    const csvOut = await convertFile(new File(['Key,Val\nAlpha,1'], 'data.csv'), 'markdown');
    expect(csvOut.text).toContain('| Alpha | 1 |');

    const htmlOut = await convertFile(
      new File(['<html><head><title>Article</title></head><body><article><h1>Article</h1><p>Readable prose paragraph with enough length for readability extraction to keep it intact.</p></article></body></html>'], 'page.html'),
      'markdown'
    );
    expect(htmlOut.text).toContain('Readable prose paragraph');

    const txtOut = await convertFile(new File(['First paragraph.\n\nSecond paragraph.'], 'plain.txt'), 'markdown');
    expect(txtOut.blocks).toHaveLength(2);
  });

  it('produces structured zero-upload printable payload for PDF target and rejects unsupported extensions', async () => {
    const mdFile = new File(['# Study Guide\n\nKey equation: $E = mc^2$.'], 'guide.md');
    const pdfOut = await convertFile(mdFile, 'pdf');
    expect(pdfOut.target).toBe('pdf');
    expect(pdfOut.fileName).toBe('guide.pdf');
    expect(pdfOut.mimeType).toBe('application/pdf');
    expect(pdfOut.printable).toBeDefined();
    expect(pdfOut.printable?.title).toBe('Study Guide');
    expect(pdfOut.printable?.blocks.length).toBeGreaterThanOrEqual(2);
    expect(pdfOut.pageCount).toBeGreaterThanOrEqual(1);

    await expect(convertFile(new File(['abc'], 'archive.rar'), 'markdown')).rejects.toMatchObject({
      code: 'unsupported'
    });

    const events = await db.timelineEvents.where('type').equals('document_converted').toArray();
    expect(events).toHaveLength(1);
  });
});
