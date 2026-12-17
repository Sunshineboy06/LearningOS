import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  OoxmlError,
  decodeXmlEntities,
  inflateRaw,
  parseCsv,
  parseDocx,
  parsePptx,
  parseXlsx,
  readZip
} from './ooxml';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// Minimal CRC-32 for building spec-compliant ZIP test buffers in memory.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

interface TestZipInput {
  name: string;
  content: string | Uint8Array;
  method?: 0 | 8 | number;
  localExtra?: Uint8Array;
  useDataDescriptor?: boolean;
}

function buildZip(entries: TestZipInput[], comment = ''): ArrayBuffer {
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const item of entries) {
    const nameBytes = encoder.encode(item.name);
    const raw = typeof item.content === 'string' ? encoder.encode(item.content) : item.content;
    const method = item.method ?? 0;
    const compressed =
      method === 8 ? new Uint8Array(deflateRawSync(raw)) : raw;
    const checksum = crc32(raw);
    const localExtra = item.localExtra ?? new Uint8Array(0);
    const flags = item.useDataDescriptor ? 0x0808 : 0x0800; // UTF-8 + optional data descriptor

    // Local File Header (30 + name + extra)
    const lfh = new Uint8Array(30 + nameBytes.length + localExtra.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, flags, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, item.useDataDescriptor ? 0 : checksum, true);
    lv.setUint32(18, item.useDataDescriptor ? 0 : compressed.length, true);
    lv.setUint32(22, item.useDataDescriptor ? 0 : raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, localExtra.length, true);
    lfh.set(nameBytes, 30);
    lfh.set(localExtra, 30 + nameBytes.length);

    const dd = item.useDataDescriptor ? new Uint8Array(16) : new Uint8Array(0);
    if (item.useDataDescriptor) {
      const dv = new DataView(dd.buffer);
      dv.setUint32(0, 0x08074b50, true);
      dv.setUint32(4, checksum, true);
      dv.setUint32(8, compressed.length, true);
      dv.setUint32(12, raw.length, true);
    }

    // Central Directory Header (46 + name)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, flags, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, compressed.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    localParts.push(lfh, compressed, dd);
    cdParts.push(cdh);
    offset += lfh.length + compressed.length + dd.length;
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const part of cdParts) cdSize += part.length;

  const commentBytes = encoder.encode(comment);
  const eocd = new Uint8Array(22 + commentBytes.length);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);
  ev.setUint16(20, commentBytes.length, true);
  eocd.set(commentBytes, 22);

  const totalLen = cdOffset + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const p of [...localParts, ...cdParts, eocd]) {
    out.set(p, cursor);
    cursor += p.length;
  }
  return out.buffer;
}

describe('ZIP reader & DEFLATE decompressor', () => {
  it('reads STORED and DEFLATE entries, extra fields, data descriptors, and archive comments', async () => {
    const repeated = 'Learning OS Next parser test! '.repeat(200);
    const zip = buildZip(
      [
        {
          name: 'hello.txt',
          content: 'Stored payload',
          method: 0,
          localExtra: new Uint8Array([1, 2, 3, 4])
        },
        {
          name: 'nested\\deflated.txt',
          content: repeated,
          method: 8,
          useDataDescriptor: true
        }
      ],
      'Test ZIP archive comment'
    );

    const files = await readZip(zip);
    expect(decoder.decode(files.get('hello.txt'))).toBe('Stored payload');
    expect(decoder.decode(files.get('nested/deflated.txt'))).toBe(repeated);
  });

  it('decompresses all RFC 1951 block types via pure-TS inflateRaw fallback', () => {
    // 1. Uncompressed (level 0 -> BTYPE 00)
    const rawUncompressed = encoder.encode('Uncompressed block test 12345');
    const storedDeflate = new Uint8Array(deflateRawSync(rawUncompressed, { level: 0 }));
    expect(decoder.decode(inflateRaw(storedDeflate))).toBe('Uncompressed block test 12345');

    // 2. Short string (typically fixed Huffman -> BTYPE 01)
    const shortInput = encoder.encode('Short fixed Huffman!');
    const fixedDeflate = new Uint8Array(deflateRawSync(shortInput, { level: 6 }));
    expect(decoder.decode(inflateRaw(fixedDeflate))).toBe('Short fixed Huffman!');

    // 3. Large repetitive + varied data (dynamic Huffman + overlapping LZ77 distance=1)
    const complexText =
      'A'.repeat(4000) +
      Array.from({ length: 400 }, (_, i) => `Section ${i}: αβγ中文测试 ${i % 17}\n`).join('');
    const dynamicDeflate = new Uint8Array(deflateRawSync(encoder.encode(complexText), { level: 9 }));
    expect(decoder.decode(inflateRaw(dynamicDeflate))).toBe(complexText);
  });

  it('falls back cleanly when DecompressionStream is unavailable', async () => {
    const orig = globalThis.DecompressionStream;
    const payload = 'Fallback without DecompressionStream '.repeat(120);
    const zip = buildZip([{ name: 'doc.txt', content: payload, method: 8 }]);
    try {
      (globalThis as { DecompressionStream?: unknown }).DecompressionStream = undefined;
      const files = await readZip(zip);
      expect(decoder.decode(files.get('doc.txt'))).toBe(payload);
    } finally {
      (globalThis as { DecompressionStream?: unknown }).DecompressionStream = orig;
    }
  });

  it('rejects invalid ZIP archives and unsupported compression methods', async () => {
    await expect(readZip(new Uint8Array([1, 2, 3, 4]).buffer)).rejects.toThrow(OoxmlError);

    const unsupported = buildZip([{ name: 'a.txt', content: 'abc', method: 99 }]);
    await expect(readZip(unsupported)).rejects.toMatchObject({ code: 'unsupported-compression' });

    // Corrupted DEFLATE payload must reject with OoxmlError('corrupted')
    expect(() => inflateRaw(new Uint8Array([0xff, 0xff, 0xff]))).toThrow(OoxmlError);

    // Enforces explicit maxBytes limit in inflateRaw
    const bigRaw = new Uint8Array(deflateRawSync(encoder.encode('B'.repeat(2048))));
    expect(() => inflateRaw(bigRaw, 256)).toThrow(OoxmlError);
  });

  it('rejects ZIP archives exceeding max entry count or declared uncompressed size quotas', async () => {
    // 1. Archive claiming 10,001 entries in EOCD
    const baseZip = new Uint8Array(buildZip([{ name: 'a.txt', content: 'ok', method: 0 }]));
    const eocdPos = baseZip.length - 22;
    new DataView(baseZip.buffer).setUint16(eocdPos + 10, 10_001, true);
    await expect(readZip(baseZip)).rejects.toMatchObject({ code: 'corrupted' });

    // 2. Single entry declaring uncompressedSize > 64 MB
    const oversizedZip = new Uint8Array(buildZip([{ name: 'bomb.txt', content: 'x', method: 8 }]));
    const cdOffset = new DataView(oversizedZip.buffer).getUint32(oversizedZip.length - 6, true);
    new DataView(oversizedZip.buffer).setUint32(cdOffset + 24, 65 * 1024 * 1024, true);
    await expect(readZip(oversizedZip)).rejects.toMatchObject({ code: 'corrupted' });
    const { importFile } = await import('./import');
    const { convertFile } = await import('./convert');
    const file = new File([oversizedZip], 'lecture.pptx');
    await expect(importFile(file)).rejects.toThrow('文件里的单个内容过大（例如视频），请删除后再导入');
    await expect(convertFile(file, 'markdown')).rejects.toMatchObject({ code: 'too-large' });

    // 3. Multiple entries whose cumulative declared uncompressedSize exceeds 128 MB
    const cumulativeZip = new Uint8Array(
      buildZip([
        { name: 'p1.txt', content: 'x', method: 8 },
        { name: 'p2.txt', content: 'y', method: 8 },
        { name: 'p3.txt', content: 'z', method: 8 }
      ])
    );
    const view = new DataView(cumulativeZip.buffer);
    let cursor = view.getUint32(cumulativeZip.length - 6, true);
    for (let i = 0; i < 3; i++) {
      view.setUint32(cursor + 24, 50 * 1024 * 1024, true);
      const nameLen = view.getUint16(cursor + 28, true);
      const extraLen = view.getUint16(cursor + 30, true);
      const commentLen = view.getUint16(cursor + 32, true);
      cursor += 46 + nameLen + extraLen + commentLen;
    }
    await expect(readZip(cumulativeZip)).rejects.toMatchObject({ code: 'corrupted' });

    // 4. Spoofed-header DEFLATE bomb (claims uncompressedSize=1 in CD, actually inflates to 8 KB)
    //    must abort mid-stream in DecompressionStream when hitting remaining total budget.
    const spoofedBomb = new Uint8Array(
      buildZip([
        { name: 'ok.txt', content: 'A'.repeat(1000), method: 8 },
        { name: 'bomb.txt', content: 'Z'.repeat(8000), method: 8 }
      ])
    );
    const bombView = new DataView(spoofedBomb.buffer);
    let bombCursor = bombView.getUint32(spoofedBomb.length - 6, true);
    // Skip first entry in CD, spoof second entry's uncompressedSize to 1 byte
    const firstNameLen = bombView.getUint16(bombCursor + 28, true);
    const firstExtraLen = bombView.getUint16(bombCursor + 30, true);
    const firstCommentLen = bombView.getUint16(bombCursor + 32, true);
    bombCursor += 46 + firstNameLen + firstExtraLen + firstCommentLen;
    bombView.setUint32(bombCursor + 24, 1, true);

    await expect(
      readZip(spoofedBomb, { maxEntryBytes: 5000, maxTotalBytes: 2000 })
    ).rejects.toMatchObject({ code: 'corrupted' });
  });
});

describe('decodeXmlEntities', () => {
  it('decodes named, decimal, and hex XML entities without double-unescaping', () => {
    expect(decodeXmlEntities('A &amp; B &lt; C &gt; &quot;D&quot; &apos;E&apos;')).toBe('A & B < C > "D" \'E\'');
    expect(decodeXmlEntities('&#65;&#x42;&#20013;&#x1F600;')).toBe('AB中😀');
    expect(decodeXmlEntities('&amp;lt;script&amp;gt;')).toBe('&lt;script&gt;');
  });
});

describe('parseDocx', () => {
  const sampleDocXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
  <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:body>
      <w:p>
        <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
        <w:r><w:t>Spaced Repetition &amp; Memory</w:t></w:r>
      </w:p>
      <w:p>
        <w:r><w:t xml:space="preserve">Active recall </w:t></w:r>
        <w:r><w:t>strengthens retrieval pathways.</w:t></w:r>
        <w:del><w:r><w:delText>deleted text</w:delText></w:r></w:del>
      </w:p>
      <w:p>
        <w:pPr><w:pStyle w:val="CustomH2"/></w:pPr>
        <w:r><w:t>Key Principles</w:t></w:r>
      </w:p>
      <w:p>
        <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>
        <w:r><w:t>Review before forgetting</w:t></w:r>
      </w:p>
      <w:p>
        <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>
        <w:r><w:t>Keep cards atomic</w:t></w:r>
      </w:p>
      <w:p>
        <w:pPr><w:pStyle w:val="Heading3"/></w:pPr>
        <w:r><w:t>Ordered Steps</w:t></w:r>
      </w:p>
      <w:p>
        <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr>
        <w:r><w:t>Import article</w:t></w:r>
      </w:p>
      <w:p>
        <w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr></w:pPr>
        <w:r><w:t>Practice recall</w:t></w:r>
      </w:p>
      <w:tbl>
        <w:tr>
          <w:tc><w:p><w:r><w:t>Metric</w:t></w:r></w:p></w:tc>
          <w:tc><w:p><w:r><w:t>Value | Target</w:t></w:r></w:p></w:tc>
        </w:tr>
        <w:tr>
          <w:tc><w:p><w:r><w:t>Retention</w:t></w:r></w:p></w:tc>
          <w:tc><w:p><w:r><w:t>90%</w:t></w:r></w:p></w:tc>
        </w:tr>
      </w:tbl>
    </w:body>
  </w:document>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
  <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:style w:type="paragraph" w:styleId="CustomH2">
      <w:name w:val="heading 2"/>
    </w:style>
  </w:styles>`;

  const numberingXml = `<?xml version="1.0" encoding="UTF-8"?>
  <w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:abstractNum w:abstractNumId="10">
      <w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl>
    </w:abstractNum>
    <w:abstractNum w:abstractNumId="20">
      <w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl>
    </w:abstractNum>
    <w:num w:numId="1"><w:abstractNumId w:val="10"/></w:num>
    <w:num w:numId="2"><w:abstractNumId w:val="20"/></w:num>
  </w:numbering>`;

  it('extracts headings, paragraphs, bullet/ordered lists, and GFM tables from DEFLATE docx', async () => {
    const zip = buildZip([
      { name: 'word/document.xml', content: sampleDocXml, method: 8 },
      { name: 'word/styles.xml', content: stylesXml, method: 8 },
      { name: 'word/numbering.xml', content: numberingXml, method: 8 }
    ]);

    const doc = await parseDocx(zip, 'Fallback Title');
    expect(doc.title).toBe('Spaced Repetition & Memory');
    expect(doc.blocks.map((b) => [b.type, b.text])).toEqual([
      ['h1', 'Spaced Repetition & Memory'],
      ['p', 'Active recall strengthens retrieval pathways.'],
      ['h2', 'Key Principles'],
      ['li', 'Review before forgetting'],
      ['li', 'Keep cards atomic'],
      ['h3', 'Ordered Steps'],
      ['li', 'Import article'],
      ['li', 'Practice recall'],
      ['p', 'Metric | Value | Target'],
      ['p', 'Retention | 90%']
    ]);

    expect(doc.markdown).toContain('# Spaced Repetition & Memory');
    expect(doc.markdown).toContain('## Key Principles');
    expect(doc.markdown).toContain('- Review before forgetting\n- Keep cards atomic');
    expect(doc.markdown).toContain('### Ordered Steps');
    expect(doc.markdown).toContain('1. Import article\n2. Practice recall');
    expect(doc.markdown).toContain('| Metric | Value \\| Target |\n| --- | --- |\n| Retention | 90% |');
  });

  it('falls back to core.xml title and fallbackTitle when no H1 exists', async () => {
    const plainDoc = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body><w:p><w:r><w:t>Simple note body.</w:t></w:r></w:p></w:body>
    </w:document>`;
    const coreXml = `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:title>Metadata Title</dc:title>
    </cp:coreProperties>`;

    const withCore = buildZip([
      { name: 'word/document.xml', content: plainDoc, method: 0 },
      { name: 'docProps/core.xml', content: coreXml, method: 0 }
    ]);
    expect((await parseDocx(withCore, 'Fallback')).title).toBe('Metadata Title');

    const withoutCore = buildZip([{ name: 'word/document.xml', content: plainDoc, method: 0 }]);
    expect((await parseDocx(withoutCore, 'Fallback Title')).title).toBe('Fallback Title');
  });

  it('handles sdt content controls, hyperlinks, quote/code styles, and CDATA in DOCX', async () => {
    const sdtDoc = `<?xml version="1.0" encoding="UTF-8"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:sdt><w:sdtContent>
          <w:p>
            <w:pPr><w:outlineLvl w:val="0"/></w:pPr>
            <w:r><w:t><![CDATA[Raw <Title> & Co]]></w:t></w:r>
          </w:p>
          <w:p>
            <w:pPr><w:pStyle w:val="Quote"/></w:pPr>
            <w:hyperlink><w:r><w:t>Quoted hyperlink text</w:t></w:r></w:hyperlink>
          </w:p>
          <w:p>
            <w:pPr><w:pStyle w:val="Code"/></w:pPr>
            <w:r><w:t>const x = 1;</w:t></w:r>
          </w:p>
        </w:sdtContent></w:sdt>
      </w:body>
    </w:document>`;

    const zip = buildZip([{ name: 'word/document.xml', content: sdtDoc, method: 8 }]);
    const doc = await parseDocx(zip);
    expect(doc.title).toBe('Raw <Title> & Co');
    expect(doc.blocks).toEqual([
      { type: 'h1', text: 'Raw <Title> & Co' },
      { type: 'quote', text: 'Quoted hyperlink text' },
      { type: 'pre', text: 'const x = 1;' }
    ]);
    expect(doc.markdown).toContain('> Quoted hyperlink text');
    expect(doc.markdown).toContain('```\nconst x = 1;\n```');
  });

  it('throws missing-part when word/document.xml is absent', async () => {
    const emptyZip = buildZip([{ name: 'other.xml', content: '<root/>', method: 0 }]);
    await expect(parseDocx(emptyZip)).rejects.toMatchObject({ code: 'missing-part' });
  });
});

describe('parsePptx', () => {
  function makeSlideXml(title: string | null, bullets: string[], slideNum?: number): string {
    const titleShape = title
      ? `<p:sp>
          <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
          <p:txBody><a:p><a:r><a:t>${title}</a:t></a:r></a:p></p:txBody>
        </p:sp>`
      : '';
    const bodyParas = bullets
      .map((b) => `<a:p><a:pPr lvl="1"><a:buChar char="•"/></a:pPr><a:r><a:t>${b}</a:t></a:r></a:p>`)
      .join('');
    const numShape = slideNum !== undefined
      ? `<p:sp>
          <p:nvSpPr><p:cNvPr id="9" name="SlideNum"/><p:nvPr><p:ph type="sldNum"/></p:nvPr></p:nvSpPr>
          <p:txBody><a:p><a:r><a:t>${slideNum}</a:t></a:r></a:p></p:txBody>
        </p:sp>`
      : '';

    return `<?xml version="1.0" encoding="UTF-8"?>
    <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld>
        <p:spTree>
          ${titleShape}
          <p:sp>
            <p:nvSpPr><p:cNvPr id="3" name="Content"/><p:nvPr/></p:nvSpPr>
            <p:txBody>${bodyParas}</p:txBody>
          </p:sp>
          ${numShape}
        </p:spTree>
      </p:cSld>
    </p:sld>`;
  }

  it('orders slides numerically (slide1, slide2, slide10) and outputs pages, blocks, and paginated markdown', async () => {
    const zip = buildZip([
      { name: 'ppt/slides/slide10.xml', content: makeSlideXml('Conclusion', ['Final point'], 10), method: 8 },
      { name: 'ppt/slides/slide2.xml', content: makeSlideXml(null, ['Unheaded slide point'], 2), method: 0 },
      { name: 'ppt/slides/slide1.xml', content: makeSlideXml('Neural Networks &amp; Attention', ['Self-attention', 'Positional encoding'], 1), method: 8 }
    ]);

    const doc = await parsePptx(zip, 'Deck Fallback');
    expect(doc.title).toBe('Neural Networks & Attention');
    expect(doc.pageCount).toBe(3);
    expect(doc.pages).toHaveLength(3);
    expect(doc.pages?.[0].page).toBe(1);
    expect(doc.pages?.[0].text).toBe('Neural Networks & Attention\nSelf-attention\nPositional encoding');
    expect(doc.pages?.[1].page).toBe(2);
    expect(doc.pages?.[1].text).toBe('Unheaded slide point');
    expect(doc.pages?.[2].page).toBe(3);
    expect(doc.pages?.[2].text).toBe('Conclusion\nFinal point');

    // Slide numbers from sldNum placeholder must be excluded
    expect(doc.markdown).not.toContain('\n10\n');
    expect(doc.markdown).toContain('## Neural Networks & Attention');
    expect(doc.markdown).toContain('## Slide 2');
    expect(doc.markdown).toContain('## Conclusion');
    expect(doc.markdown.split('\n\n---\n\n')).toHaveLength(3);
  });

  it('extracts grouped shapes and embedded tables from slides', async () => {
    const richSlide = `<?xml version="1.0" encoding="UTF-8"?>
    <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <p:cSld>
        <p:spTree>
          <p:grpSp>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="2" name="GroupTitle"/><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr>
              <p:txBody><a:p><a:r><a:t>Grouped Deck</a:t></a:r></a:p></p:txBody>
            </p:sp>
          </p:grpSp>
          <p:graphicFrame>
            <a:graphic><a:graphicData>
              <a:tbl>
                <a:tr>
                  <a:tc><a:txBody><a:p><a:r><a:t>Col A</a:t></a:r></a:p></a:txBody></a:tc>
                  <a:tc><a:txBody><a:p><a:r><a:t>Col B</a:t></a:r></a:p></a:txBody></a:tc>
                </a:tr>
                <a:tr>
                  <a:tc><a:txBody><a:p><a:r><a:t>1</a:t></a:r></a:p></a:txBody></a:tc>
                  <a:tc><a:txBody><a:p><a:r><a:t>2</a:t></a:r></a:p></a:txBody></a:tc>
                </a:tr>
              </a:tbl>
            </a:graphicData></a:graphic>
          </p:graphicFrame>
        </p:spTree>
      </p:cSld>
    </p:sld>`;

    const zip = buildZip([{ name: 'ppt/slides/slide1.xml', content: richSlide, method: 8 }]);
    const doc = await parsePptx(zip);
    expect(doc.title).toBe('Grouped Deck');
    expect(doc.markdown).toContain('| Col A | Col B |\n| --- | --- |\n| 1 | 2 |');
  });
});

describe('parseXlsx', () => {
  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8"?>
  <sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
    <si><t>Word</t></si>
    <si><t>Meaning</t></si>
    <si><t>Score</t></si>
    <si><r><t>ab</t></r><r><t>andon</t></r></si>
    <si><t>放弃</t></si>
  </sst>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?>
  <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
    <sheets>
      <sheet name="Vocabulary" sheetId="1" r:id="rId1"/>
      <sheet name="Summary" sheetId="2" r:id="rId2"/>
    </sheets>
  </workbook>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8"?>
  <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
    <Relationship Id="rId1" Target="worksheets/sheet1.xml"/>
    <Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/>
  </Relationships>`;

  const sheet1Xml = `<?xml version="1.0" encoding="UTF-8"?>
  <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
    <sheetData>
      <row r="1">
        <c r="A1" t="s"><v>0</v></c>
        <c r="B1" t="s"><v>1</v></c>
        <c r="C1" t="s"><v>2</v></c>
      </row>
      <row r="2">
        <c r="A2" t="s"><v>3</v></c>
        <c r="B2" t="s"><v>4</v></c>
        <c r="C2"><v>98</v></c>
      </row>
      <row r="3">
        <c r="A3" t="inlineStr"><is><t>resilient</t></is></c>
        <c r="C3" t="b"><v>1</v></c>
      </row>
    </sheetData>
  </worksheet>`;

  const sheet2Xml = `<?xml version="1.0" encoding="UTF-8"?>
  <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
    <sheetData>
      <row r="1">
        <c r="A1" t="str"><v>Total</v></c>
        <c r="B1"><v>2</v></c>
      </row>
    </sheetData>
  </worksheet>`;

  it('parses sharedStrings, workbook sheets, sparse cells, inlineStr, and booleans into GFM tables', async () => {
    const zip = buildZip([
      { name: 'xl/sharedStrings.xml', content: sharedStringsXml, method: 8 },
      { name: 'xl/workbook.xml', content: workbookXml, method: 8 },
      { name: 'xl/_rels/workbook.xml.rels', content: relsXml, method: 8 },
      { name: 'xl/worksheets/sheet1.xml', content: sheet1Xml, method: 8 },
      { name: 'xl/worksheets/sheet2.xml', content: sheet2Xml, method: 0 }
    ]);

    const doc = await parseXlsx(zip, 'Study Sheet');
    expect(doc.title).toBe('Study Sheet');
    expect(doc.pageCount).toBe(2);
    expect(doc.markdown).toContain('## Vocabulary');
    expect(doc.markdown).toContain('| Word | Meaning | Score |');
    expect(doc.markdown).toContain('| abandon | 放弃 | 98 |');
    expect(doc.markdown).toContain('| resilient |  | TRUE |');
    expect(doc.markdown).toContain('## Summary');
    expect(doc.markdown).toContain('| Total | 2 |');
    expect(doc.blocks.some((b) => b.type === 'h2' && b.text === 'Vocabulary')).toBe(true);
    expect(doc.blocks.some((b) => b.type === 'p' && b.text === 'abandon | 放弃 | 98')).toBe(true);
  });

  it('discovers worksheets without workbook.xml and handles multi-letter column refs (AA1)', async () => {
    const bareSheet = `<?xml version="1.0" encoding="UTF-8"?>
    <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <sheetData>
        <row r="1">
          <c r="A1" t="inlineStr"><is><t>First</t></is></c>
          <c r="AA1" t="inlineStr"><is><t>Col27</t></is></c>
        </row>
      </sheetData>
    </worksheet>`;
    const zip = buildZip([{ name: 'xl/worksheets/sheet1.xml', content: bareSheet, method: 0 }]);
    const doc = await parseXlsx(zip);
    expect(doc.title).toBe('Sheet1');
    expect(doc.markdown).toContain('## Sheet1');
    expect(doc.markdown).toContain('Col27');
    // 27 columns -> 28 pipe characters on header row
    const headerRow = doc.markdown.split('\n').find((line) => line.startsWith('| First')) ?? '';
    expect(headerRow.split('|').length - 2).toBe(27);
  });

  it('rejects malicious huge sparse column references (e.g. ZZZZZZ1 / XFE1) to prevent OOM', async () => {
    const oomSheet = `<?xml version="1.0" encoding="UTF-8"?>
    <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <sheetData>
        <row r="1">
          <c r="ZZZZZZ1" t="inlineStr"><is><t>Boom</t></is></c>
        </row>
      </sheetData>
    </worksheet>`;
    const oomZip = buildZip([{ name: 'xl/worksheets/sheet1.xml', content: oomSheet, method: 0 }]);
    await expect(parseXlsx(oomZip)).rejects.toMatchObject({ code: 'corrupted' });

    // XFE1 = column index 16384 (1 past Excel's 16,384-column limit XFD)
    const boundarySheet = `<?xml version="1.0" encoding="UTF-8"?>
    <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
      <sheetData>
        <row r="1">
          <c r="XFE1" t="inlineStr"><is><t>OverLimit</t></is></c>
        </row>
      </sheetData>
    </worksheet>`;
    const boundaryZip = buildZip([{ name: 'xl/worksheets/sheet1.xml', content: boundarySheet, method: 0 }]);
    await expect(parseXlsx(boundaryZip)).rejects.toMatchObject({ code: 'corrupted' });
  });
});

describe('parseCsv', () => {
  it('handles escaped double quotes, embedded commas, embedded newlines, pipes, and BOM', () => {
    const csv = [
      '\ufeffTerm,Definition,Example',
      '"ab,stract","A ""concise"" summary","Line 1\nLine 2"',
      '"pipe | test","Plain value","With\r\nCRLF inside"',
      ''
    ].join('\r\n');

    const doc = parseCsv(csv, 'Glossary');
    expect(doc.title).toBe('Glossary');
    expect(doc.blocks).toHaveLength(3);
    expect(doc.blocks[0]).toEqual({ type: 'p', text: 'Term | Definition | Example' });
    expect(doc.blocks[1]).toEqual({
      type: 'p',
      text: 'ab,stract | A "concise" summary | Line 1 Line 2'
    });
    expect(doc.markdown).toBe(
      [
        '| Term | Definition | Example |',
        '| --- | --- | --- |',
        '| ab,stract | A "concise" summary | Line 1 Line 2 |',
        '| pipe \\| test | Plain value | With CRLF inside |'
      ].join('\n')
    );
  });

  it('returns empty blocks and markdown for blank CSV input', () => {
    const doc = parseCsv('   \n\r\n  ', 'Empty CSV');
    expect(doc).toEqual({ title: 'Empty CSV', markdown: '', blocks: [] });
  });
});
