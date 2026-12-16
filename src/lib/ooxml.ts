import type { Block, BlockType } from './types';

export interface ParsedPage {
  page: number;
  text: string;
  blocks?: Block[];
}

export interface ParsedDocument {
  title: string;
  markdown: string;
  blocks: Block[];
  pageCount?: number;
  pages?: ParsedPage[];
}

export interface ZipEntry {
  name: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  crc32: number;
  localHeaderOffset: number;
  compressedData: Uint8Array;
}

export type OoxmlErrorCode =
  | 'invalid-zip'
  | 'unsupported-compression'
  | 'corrupted'
  | 'missing-part'
  | 'empty';

export class OoxmlError extends Error {
  constructor(
    public code: OoxmlErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'OoxmlError';
  }
}

const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const SIG_ZIP64_EOCD = 0x06064b50;
const SIG_CENTRAL_DIR = 0x02014b50;
const SIG_LOCAL_HEADER = 0x04034b50;

const MAX_ENTRY_BYTES = 64 * 1024 * 1024;
const MAX_TOTAL_BYTES = 128 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 10_000;
const MAX_XLSX_COLUMNS = 16_384;

const utf8Decoder = new TextDecoder('utf-8', { fatal: false });

// ---------- RFC 1951 pure-TS raw DEFLATE fallback ----------

interface HuffmanTable {
  counts: Int32Array;
  symbols: Uint16Array;
}

const LENGTH_BASE = new Uint16Array([
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
  35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258
]);
const LENGTH_EXTRA = new Uint8Array([
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
  3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0
]);
const DIST_BASE = new Uint16Array([
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
  257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577
]);
const DIST_EXTRA = new Uint8Array([
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
  7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13
]);
const CODE_LENGTH_ORDER = new Uint8Array([
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15
]);

function buildHuffman(lengths: Uint8Array, count: number): HuffmanTable {
  const counts = new Int32Array(16);
  for (let i = 0; i < count; i++) {
    const len = lengths[i];
    if (len > 15) throw new OoxmlError('corrupted', 'Invalid Huffman code length');
    counts[len]++;
  }
  counts[0] = 0;
  const offsets = new Int32Array(16);
  let total = 0;
  for (let len = 1; len <= 15; len++) {
    offsets[len] = total;
    total += counts[len];
  }
  const symbols = new Uint16Array(total);
  for (let sym = 0; sym < count; sym++) {
    const len = lengths[sym];
    if (len !== 0) {
      symbols[offsets[len]++] = sym;
    }
  }
  return { counts, symbols };
}

const FIXED_LIT_TABLE: HuffmanTable = (() => {
  const lengths = new Uint8Array(288);
  lengths.fill(8, 0, 144);
  lengths.fill(9, 144, 256);
  lengths.fill(7, 256, 280);
  lengths.fill(8, 280, 288);
  return buildHuffman(lengths, 288);
})();

const FIXED_DIST_TABLE: HuffmanTable = (() => {
  const lengths = new Uint8Array(32);
  lengths.fill(5);
  return buildHuffman(lengths, 32);
})();

/** Pure TypeScript RFC 1951 raw DEFLATE decompressor (fallback when DecompressionStream is unavailable). */
export function inflateRaw(compressed: Uint8Array, maxBytes = MAX_ENTRY_BYTES): Uint8Array {
  let pos = 0;
  let bitBuf = 0;
  let bitCount = 0;

  let out = new Uint8Array(Math.min(maxBytes, Math.max(256, compressed.length * 2)));
  let outLen = 0;

  function ensureCapacity(extra: number): void {
    const needed = outLen + extra;
    if (needed > maxBytes) {
      throw new OoxmlError('corrupted', 'Decompressed entry exceeds maximum allowed size');
    }
    if (needed <= out.length) return;
    let nextSize = out.length;
    while (nextSize < needed) {
      nextSize = Math.min(maxBytes, Math.max(nextSize * 2, needed));
    }
    const grown = new Uint8Array(nextSize);
    grown.set(out.subarray(0, outLen));
    out = grown;
  }

  function readBit(): number {
    if (bitCount === 0) {
      if (pos >= compressed.length) {
        throw new OoxmlError('corrupted', 'Unexpected end of DEFLATE stream');
      }
      bitBuf = compressed[pos++];
      bitCount = 8;
    }
    const bit = bitBuf & 1;
    bitBuf >>>= 1;
    bitCount--;
    return bit;
  }

  function readBits(n: number): number {
    let val = 0;
    for (let i = 0; i < n; i++) {
      val |= readBit() << i;
    }
    return val;
  }

  function decodeSymbol(table: HuffmanTable): number {
    let code = 0;
    let first = 0;
    let index = 0;
    for (let len = 1; len <= 15; len++) {
      code |= readBit();
      const count = table.counts[len];
      if (code - count < first) {
        return table.symbols[index + (code - first)];
      }
      index += count;
      first += count;
      first <<= 1;
      code <<= 1;
    }
    throw new OoxmlError('corrupted', 'Invalid Huffman symbol in DEFLATE stream');
  }

  function decodeHuffmanBlock(litTable: HuffmanTable, distTable: HuffmanTable): void {
    for (;;) {
      const sym = decodeSymbol(litTable);
      if (sym < 256) {
        ensureCapacity(1);
        out[outLen++] = sym;
      } else if (sym === 256) {
        return;
      } else {
        const lenIdx = sym - 257;
        if (lenIdx < 0 || lenIdx >= LENGTH_BASE.length) {
          throw new OoxmlError('corrupted', 'Invalid length symbol in DEFLATE stream');
        }
        const length = LENGTH_BASE[lenIdx] + (LENGTH_EXTRA[lenIdx] ? readBits(LENGTH_EXTRA[lenIdx]) : 0);
        const distSym = decodeSymbol(distTable);
        if (distSym >= DIST_BASE.length) {
          throw new OoxmlError('corrupted', 'Invalid distance symbol in DEFLATE stream');
        }
        const distance = DIST_BASE[distSym] + (DIST_EXTRA[distSym] ? readBits(DIST_EXTRA[distSym]) : 0);
        if (distance > outLen) {
          throw new OoxmlError('corrupted', 'Distance exceeds output buffer in DEFLATE stream');
        }
        ensureCapacity(length);
        let src = outLen - distance;
        for (let i = 0; i < length; i++) {
          out[outLen++] = out[src++];
        }
      }
    }
  }

  let isFinal = 0;
  while (!isFinal) {
    isFinal = readBit();
    const btype = readBits(2);

    if (btype === 0) {
      bitBuf = 0;
      bitCount = 0;
      if (pos + 4 > compressed.length) {
        throw new OoxmlError('corrupted', 'Truncated stored DEFLATE block');
      }
      const len = compressed[pos] | (compressed[pos + 1] << 8);
      const nlen = compressed[pos + 2] | (compressed[pos + 3] << 8);
      pos += 4;
      if ((len ^ 0xffff) !== nlen) {
        throw new OoxmlError('corrupted', 'Corrupted stored DEFLATE block length check');
      }
      if (pos + len > compressed.length) {
        throw new OoxmlError('corrupted', 'Truncated stored DEFLATE block payload');
      }
      ensureCapacity(len);
      out.set(compressed.subarray(pos, pos + len), outLen);
      outLen += len;
      pos += len;
    } else if (btype === 1) {
      decodeHuffmanBlock(FIXED_LIT_TABLE, FIXED_DIST_TABLE);
    } else if (btype === 2) {
      const hlit = readBits(5) + 257;
      const hdist = readBits(5) + 1;
      const hclen = readBits(4) + 4;
      const codeLengths = new Uint8Array(19);
      for (let i = 0; i < hclen; i++) {
        codeLengths[CODE_LENGTH_ORDER[i]] = readBits(3);
      }
      const codeLenTable = buildHuffman(codeLengths, 19);
      const totalLengths = hlit + hdist;
      const lengths = new Uint8Array(totalLengths);
      let idx = 0;
      while (idx < totalLengths) {
        const sym = decodeSymbol(codeLenTable);
        if (sym <= 15) {
          lengths[idx++] = sym;
        } else if (sym === 16) {
          if (idx === 0) {
            throw new OoxmlError('corrupted', 'Invalid repeat code length at start');
          }
          const repeat = 3 + readBits(2);
          const prev = lengths[idx - 1];
          if (idx + repeat > totalLengths) {
            throw new OoxmlError('corrupted', 'Code length repeat exceeds table size');
          }
          lengths.fill(prev, idx, idx + repeat);
          idx += repeat;
        } else if (sym === 17) {
          const repeat = 3 + readBits(3);
          if (idx + repeat > totalLengths) {
            throw new OoxmlError('corrupted', 'Zero length repeat exceeds table size');
          }
          idx += repeat;
        } else if (sym === 18) {
          const repeat = 11 + readBits(7);
          if (idx + repeat > totalLengths) {
            throw new OoxmlError('corrupted', 'Long zero length repeat exceeds table size');
          }
          idx += repeat;
        } else {
          throw new OoxmlError('corrupted', 'Unknown code length symbol');
        }
      }
      const litTable = buildHuffman(lengths.subarray(0, hlit), hlit);
      const distTable = buildHuffman(lengths.subarray(hlit, totalLengths), hdist);
      decodeHuffmanBlock(litTable, distTable);
    } else {
      throw new OoxmlError('corrupted', 'Reserved DEFLATE block type (3)');
    }
  }

  return out.subarray(0, outLen);
}

async function decompressDeflateRaw(compressed: Uint8Array, maxBytes = MAX_ENTRY_BYTES): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'function') {
    let ds: DecompressionStream | null = null;
    try {
      ds = new DecompressionStream('deflate-raw');
    } catch {
      ds = null;
    }

    if (ds) {
      let limitExceeded = false;
      try {
        const writer = ds.writable.getWriter();
        const reader = ds.readable.getReader();

        const copy = new Uint8Array(compressed.byteLength);
        copy.set(compressed);

        const writePromise = writer
          .write(copy)
          .then(() => writer.close())
          .catch((err) => {
            if (!limitExceeded) throw err;
          });

        const readPromise = (async () => {
          const chunks: Uint8Array[] = [];
          let total = 0;
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) {
              total += value.byteLength;
              if (total > maxBytes) {
                limitExceeded = true;
                void writer.abort().catch(() => {});
                await reader.cancel().catch(() => {});
                throw new OoxmlError('corrupted', 'Decompressed entry exceeds maximum allowed size');
              }
              chunks.push(value);
            }
          }
          const result = new Uint8Array(total);
          let offset = 0;
          for (const chunk of chunks) {
            result.set(chunk, offset);
            offset += chunk.byteLength;
          }
          return result;
        })();

        const [, result] = await Promise.all([writePromise, readPromise]);
        return result;
      } catch (err) {
        if (limitExceeded) {
          throw new OoxmlError('corrupted', 'Decompressed entry exceeds maximum allowed size');
        }
        if (err instanceof OoxmlError) throw err;
        // Fall through to pure-TS RFC 1951 decompressor only when native stream fails unexpectedly.
      }
    }
  }
  return inflateRaw(compressed, maxBytes);
}

// ---------- Lightweight ZIP Reader ----------

function toUint8Array(data: ArrayBuffer | Uint8Array): Uint8Array {
  return data instanceof Uint8Array ? data : new Uint8Array(data);
}

function normalizeZipPath(raw: string): string {
  return raw.replace(/\\/g, '/').replace(/^(?:\.\/|\/)+/, '');
}

function readUint64AsSafeNumber(view: DataView, offset: number): number {
  const low = view.getUint32(offset, true);
  const high = view.getUint32(offset + 4, true);
  return high * 0x100000000 + low;
}

function findEocdOffset(bytes: Uint8Array, view: DataView): number {
  const len = bytes.byteLength;
  if (len < 22) {
    throw new OoxmlError('invalid-zip', 'Data too small to be a ZIP archive');
  }
  const minOffset = Math.max(0, len - 22 - 65535);
  let fallback = -1;
  for (let i = len - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === SIG_EOCD) {
      const commentLen = view.getUint16(i + 20, true);
      if (i + 22 + commentLen === len) {
        return i;
      }
      if (fallback === -1) fallback = i;
    }
  }
  if (fallback !== -1) return fallback;
  throw new OoxmlError('invalid-zip', 'ZIP End of Central Directory record not found');
}

/** Parses ZIP Central Directory & Local File Headers without decompressing payloads. */
export function parseZipEntries(data: ArrayBuffer | Uint8Array): ZipEntry[] {
  const bytes = toUint8Array(data);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findEocdOffset(bytes, view);

  let totalEntries = view.getUint16(eocdOffset + 10, true);
  let cdSize = view.getUint32(eocdOffset + 12, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);

  // Support ZIP64 EOCD if standard fields are maxed out.
  if (
    (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) &&
    eocdOffset >= 20 &&
    view.getUint32(eocdOffset - 20, true) === SIG_ZIP64_LOCATOR
  ) {
    const zip64EocdOffset = readUint64AsSafeNumber(view, eocdOffset - 12);
    if (zip64EocdOffset + 56 <= bytes.byteLength && view.getUint32(zip64EocdOffset, true) === SIG_ZIP64_EOCD) {
      totalEntries = readUint64AsSafeNumber(view, zip64EocdOffset + 32);
      cdSize = readUint64AsSafeNumber(view, zip64EocdOffset + 40);
      cdOffset = readUint64AsSafeNumber(view, zip64EocdOffset + 48);
    }
  }

  if (totalEntries > MAX_ZIP_ENTRIES) {
    throw new OoxmlError('corrupted', `ZIP archive exceeds maximum allowed entry count (${MAX_ZIP_ENTRIES})`);
  }

  if (cdOffset + cdSize > bytes.byteLength) {
    throw new OoxmlError('invalid-zip', 'ZIP Central Directory extends past end of file');
  }

  const entries: ZipEntry[] = [];
  let cursor = cdOffset;
  const cdEnd = cdOffset + cdSize;

  for (let i = 0; i < totalEntries && cursor < cdEnd; i++) {
    if (entries.length >= MAX_ZIP_ENTRIES) {
      throw new OoxmlError('corrupted', `ZIP archive exceeds maximum allowed entry count (${MAX_ZIP_ENTRIES})`);
    }
    if (cursor + 46 > bytes.byteLength || view.getUint32(cursor, true) !== SIG_CENTRAL_DIR) {
      throw new OoxmlError('invalid-zip', 'Corrupted ZIP Central Directory entry');
    }
    const compressionMethod = view.getUint16(cursor + 10, true);
    const crc32 = view.getUint32(cursor + 16, true);
    let compressedSize = view.getUint32(cursor + 20, true);
    let uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    let localHeaderOffset = view.getUint32(cursor + 42, true);

    const nameStart = cursor + 46;
    const extraStart = nameStart + nameLen;
    const nextCursor = extraStart + extraLen + commentLen;
    if (nextCursor > bytes.byteLength) {
      throw new OoxmlError('invalid-zip', 'ZIP Central Directory entry truncated');
    }

    // Parse ZIP64 extra field (header ID 0x0001) when sizes/offset overflow 32-bit.
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
      let ex = extraStart;
      const exEnd = extraStart + extraLen;
      while (ex + 4 <= exEnd) {
        const headerId = view.getUint16(ex, true);
        const fieldSize = view.getUint16(ex + 2, true);
        const fieldStart = ex + 4;
        if (headerId === 0x0001 && fieldStart + fieldSize <= exEnd) {
          let p = fieldStart;
          if (uncompressedSize === 0xffffffff && p + 8 <= fieldStart + fieldSize) {
            uncompressedSize = readUint64AsSafeNumber(view, p);
            p += 8;
          }
          if (compressedSize === 0xffffffff && p + 8 <= fieldStart + fieldSize) {
            compressedSize = readUint64AsSafeNumber(view, p);
            p += 8;
          }
          if (localHeaderOffset === 0xffffffff && p + 8 <= fieldStart + fieldSize) {
            localHeaderOffset = readUint64AsSafeNumber(view, p);
          }
          break;
        }
        ex = fieldStart + fieldSize;
      }
    }

    const rawName = utf8Decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    const name = normalizeZipPath(rawName);
    cursor = nextCursor;

    if (!name || name.endsWith('/')) continue;

    if (localHeaderOffset + 30 > bytes.byteLength || view.getUint32(localHeaderOffset, true) !== SIG_LOCAL_HEADER) {
      throw new OoxmlError('invalid-zip', `Invalid Local File Header for "${name}"`);
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.byteLength) {
      throw new OoxmlError('invalid-zip', `Compressed data out of bounds for "${name}"`);
    }

    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      crc32,
      localHeaderOffset,
      compressedData: bytes.subarray(dataStart, dataEnd)
    });
  }

  return entries;
}

export interface ReadZipOptions {
  maxEntryBytes?: number;
  maxTotalBytes?: number;
  maxEntries?: number;
}

/** Reads and decompresses all files in a ZIP archive (supports method 0 STORED and method 8 DEFLATE). */
export async function readZip(
  data: ArrayBuffer | Uint8Array,
  opts: ReadZipOptions = {}
): Promise<Map<string, Uint8Array>> {
  const maxEntryBytes = opts.maxEntryBytes ?? MAX_ENTRY_BYTES;
  const maxTotalBytes = opts.maxTotalBytes ?? MAX_TOTAL_BYTES;
  const maxEntries = opts.maxEntries ?? MAX_ZIP_ENTRIES;

  const entries = parseZipEntries(data);
  if (entries.length > maxEntries) {
    throw new OoxmlError('corrupted', `ZIP archive exceeds maximum allowed entry count (${maxEntries})`);
  }

  let totalDeclaredUncompressed = 0;
  for (const entry of entries) {
    if (entry.uncompressedSize > maxEntryBytes) {
      throw new OoxmlError('corrupted', `Entry "${entry.name}" declared size exceeds maximum allowed size`);
    }
    totalDeclaredUncompressed += entry.uncompressedSize;
    if (totalDeclaredUncompressed > maxTotalBytes) {
      throw new OoxmlError('corrupted', 'Total declared archive size exceeds limit');
    }
  }

  const files = new Map<string, Uint8Array>();
  let totalDecompressed = 0;

  for (const entry of entries) {
    const remainingTotal = maxTotalBytes - totalDecompressed;
    if (remainingTotal <= 0) {
      throw new OoxmlError('corrupted', 'Total decompressed archive size exceeds limit');
    }
    const entryBudget = Math.min(maxEntryBytes, remainingTotal);

    let content: Uint8Array;
    if (entry.compressionMethod === 0) {
      if (entry.compressedData.byteLength > entryBudget) {
        throw new OoxmlError('corrupted', `Entry "${entry.name}" exceeds maximum allowed size`);
      }
      content = entry.compressedData.slice();
    } else if (entry.compressionMethod === 8) {
      content = await decompressDeflateRaw(entry.compressedData, entryBudget);
    } else {
      throw new OoxmlError(
        'unsupported-compression',
        `Unsupported ZIP compression method ${entry.compressionMethod} for "${entry.name}"`
      );
    }

    totalDecompressed += content.byteLength;
    if (totalDecompressed > maxTotalBytes) {
      throw new OoxmlError('corrupted', 'Total decompressed archive size exceeds limit');
    }
    files.set(entry.name, content);
  }

  return files;
}

function getZipText(files: Map<string, Uint8Array>, targetPath: string): string | null {
  const direct = files.get(targetPath);
  if (direct) return utf8Decoder.decode(direct);
  const lower = targetPath.toLowerCase();
  for (const [key, value] of files) {
    if (key.toLowerCase() === lower) {
      return utf8Decoder.decode(value);
    }
  }
  return null;
}

// ---------- Safe Lightweight XML Parser & Entity Decoder ----------

const NAMED_XML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0'
};

/** Decodes XML character entities in a single pass (never double-unescapes). */
export function decodeXmlEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity[0] === '#') {
      const codePoint =
        entity[1] === 'x' || entity[1] === 'X'
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);
      if (!Number.isFinite(codePoint) || codePoint < 0 || codePoint > 0x10ffff) return match;
      if (codePoint >= 0xd800 && codePoint <= 0xdfff) return '\ufffd';
      try {
        return String.fromCodePoint(codePoint);
      } catch {
        return match;
      }
    }
    return Object.hasOwn(NAMED_XML_ENTITIES, entity) ? NAMED_XML_ENTITIES[entity] : match;
  });
}

interface XmlElement {
  kind: 'element';
  name: string;
  localName: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}

interface XmlText {
  kind: 'text';
  text: string;
}

type XmlNode = XmlElement | XmlText;

function localTagName(name: string): string {
  const idx = name.indexOf(':');
  return idx >= 0 ? name.slice(idx + 1) : name;
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  for (const m of raw.matchAll(attrRe)) {
    const key = m[1];
    const value = decodeXmlEntities(m[2] ?? m[3] ?? '');
    attrs[key] = value;
  }
  return attrs;
}

function parseXml(xml: string): XmlElement {
  const source = xml.startsWith('\ufeff') ? xml.slice(1) : xml;
  const root: XmlElement = {
    kind: 'element',
    name: '#document',
    localName: '#document',
    attrs: {},
    children: []
  };
  const stack: XmlElement[] = [root];
  let i = 0;
  const len = source.length;

  while (i < len) {
    const lt = source.indexOf('<', i);
    if (lt < 0) {
      const tail = source.slice(i);
      if (tail) stack[stack.length - 1].children.push({ kind: 'text', text: decodeXmlEntities(tail) });
      break;
    }
    if (lt > i) {
      const chunk = source.slice(i, lt);
      stack[stack.length - 1].children.push({ kind: 'text', text: decodeXmlEntities(chunk) });
    }

    // Comments <!-- ... -->
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt + 4);
      i = end >= 0 ? end + 3 : len;
      continue;
    }

    // CDATA <![CDATA[ ... ]]>
    if (source.startsWith('<![CDATA[', lt)) {
      const end = source.indexOf(']]>', lt + 9);
      const rawText = end >= 0 ? source.slice(lt + 9, end) : source.slice(lt + 9);
      if (rawText) stack[stack.length - 1].children.push({ kind: 'text', text: rawText });
      i = end >= 0 ? end + 3 : len;
      continue;
    }

    // Processing instruction <? ... ?>
    if (source.startsWith('<?', lt)) {
      const end = source.indexOf('?>', lt + 2);
      i = end >= 0 ? end + 2 : len;
      continue;
    }

    // DOCTYPE / declaration <! ... >
    if (source.startsWith('<!', lt)) {
      let cursor = lt + 2;
      let bracketDepth = 0;
      while (cursor < len) {
        const ch = source[cursor++];
        if (ch === '[') bracketDepth++;
        else if (ch === ']' && bracketDepth > 0) bracketDepth--;
        else if (ch === '>' && bracketDepth === 0) break;
      }
      i = cursor;
      continue;
    }

    // Find closing '>' outside quoted attribute values.
    let gt = lt + 1;
    let quote: string | null = null;
    while (gt < len) {
      const ch = source[gt];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      gt++;
    }
    if (gt >= len) break;

    const tagContent = source.slice(lt + 1, gt).trim();
    i = gt + 1;

    if (!tagContent) continue;

    // Closing tag </name>
    if (tagContent[0] === '/') {
      const closeName = tagContent.slice(1).trim();
      const closeLocal = localTagName(closeName);
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s].name === closeName || stack[s].localName === closeLocal) {
          stack.length = s;
          break;
        }
      }
      continue;
    }

    const selfClosing = tagContent.endsWith('/');
    const inner = selfClosing ? tagContent.slice(0, -1).trimEnd() : tagContent;
    const spaceIdx = inner.search(/\s/);
    const tagName = spaceIdx >= 0 ? inner.slice(0, spaceIdx) : inner;
    const attrPart = spaceIdx >= 0 ? inner.slice(spaceIdx + 1) : '';
    if (!tagName) continue;

    const el: XmlElement = {
      kind: 'element',
      name: tagName,
      localName: localTagName(tagName),
      attrs: attrPart ? parseAttributes(attrPart) : {},
      children: []
    };

    stack[stack.length - 1].children.push(el);
    if (!selfClosing) {
      stack.push(el);
    }
  }

  return root;
}

function getAttr(el: XmlElement, name: string): string | undefined {
  if (Object.hasOwn(el.attrs, name)) return el.attrs[name];
  const suffix = `:${name}`;
  for (const [k, v] of Object.entries(el.attrs)) {
    if (k.endsWith(suffix)) return v;
  }
  return undefined;
}

function childElements(el: XmlElement, localName?: string): XmlElement[] {
  const out: XmlElement[] = [];
  for (const child of el.children) {
    if (child.kind === 'element' && (!localName || child.localName === localName)) {
      out.push(child);
    }
  }
  return out;
}

function findFirst(el: XmlElement, localName: string): XmlElement | null {
  for (const child of el.children) {
    if (child.kind === 'element') {
      if (child.localName === localName) return child;
      const nested = findFirst(child, localName);
      if (nested) return nested;
    }
  }
  return null;
}

function findAll(el: XmlElement, localName: string, acc: XmlElement[] = []): XmlElement[] {
  for (const child of el.children) {
    if (child.kind === 'element') {
      if (child.localName === localName) acc.push(child);
      findAll(child, localName, acc);
    }
  }
  return acc;
}

function elementText(el: XmlElement): string {
  let out = '';
  for (const child of el.children) {
    if (child.kind === 'text') out += child.text;
    else out += elementText(child);
  }
  return out;
}

function extractCoreTitle(files: Map<string, Uint8Array>): string | undefined {
  const coreXml = getZipText(files, 'docProps/core.xml');
  if (!coreXml) return undefined;
  const doc = parseXml(coreXml);
  const titleEl = findFirst(doc, 'title');
  const text = titleEl ? elementText(titleEl).trim() : '';
  return text || undefined;
}

// ---------- Markdown Table Formatting Helper ----------

function escapeTableCell(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|');
}

function formatGfmTable(rows: string[][]): string {
  if (rows.length === 0) return '';
  const colCount = Math.max(...rows.map((r) => r.length));
  if (colCount === 0) return '';

  const normalizeRow = (row: string[]): string[] => {
    const cells: string[] = [];
    for (let c = 0; c < colCount; c++) {
      cells.push(escapeTableCell(row[c] ?? ''));
    }
    return cells;
  };

  const header = normalizeRow(rows[0]);
  const lines: string[] = [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`
  ];
  for (let r = 1; r < rows.length; r++) {
    lines.push(`| ${normalizeRow(rows[r]).join(' | ')} |`);
  }
  return lines.join('\n');
}

function rowToBlockText(row: string[]): string {
  return row
    .map((cell) => cell.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim())
    .join(' | ')
    .trim();
}

// ---------- DOCX Parser ----------

interface DocxStyleInfo {
  headingLevel?: number; // 1..6
  isTitle?: boolean;
  isQuote?: boolean;
  isCode?: boolean;
  isList?: boolean;
}

function detectStyleKind(rawName: string): DocxStyleInfo {
  const normalized = rawName.trim().toLowerCase();
  if (!normalized) return {};
  if (normalized === 'title' || normalized === '标题') return { isTitle: true, headingLevel: 1 };
  const headingMatch =
    normalized.match(/^heading\s*([1-6])$/) ??
    normalized.match(/^h([1-6])$/) ??
    normalized.match(/^标题\s*([1-6])$/);
  if (headingMatch) {
    return { headingLevel: Number.parseInt(headingMatch[1], 10) };
  }
  if (normalized.includes('quote') || normalized === 'blocktext') {
    return { isQuote: true };
  }
  if (normalized.includes('code') || normalized.includes('preformatted')) {
    return { isCode: true };
  }
  if (normalized.includes('list') || normalized.includes('bullet')) {
    return { isList: true };
  }
  return {};
}

function parseDocxStyles(files: Map<string, Uint8Array>): Map<string, DocxStyleInfo> {
  const map = new Map<string, DocxStyleInfo>();
  const xml = getZipText(files, 'word/styles.xml');
  if (!xml) return map;
  const doc = parseXml(xml);
  for (const styleEl of findAll(doc, 'style')) {
    const id = getAttr(styleEl, 'styleId');
    if (!id) continue;
    const nameEl = findFirst(styleEl, 'name');
    const nameVal = nameEl ? getAttr(nameEl, 'val') ?? '' : '';
    const info: DocxStyleInfo = {
      ...detectStyleKind(id),
      ...detectStyleKind(nameVal)
    };
    const outlineEl = findFirst(styleEl, 'outlineLvl');
    if (outlineEl && info.headingLevel === undefined) {
      const lvl = Number.parseInt(getAttr(outlineEl, 'val') ?? '', 10);
      if (Number.isFinite(lvl) && lvl >= 0 && lvl <= 5) {
        info.headingLevel = lvl + 1;
      }
    }
    map.set(id, info);
  }
  return map;
}

function parseDocxNumbering(files: Map<string, Uint8Array>): Map<string, boolean> {
  // Returns map of numId -> true if ordered list, false if bullet list.
  const orderedByNumId = new Map<string, boolean>();
  const xml = getZipText(files, 'word/numbering.xml');
  if (!xml) return orderedByNumId;

  const doc = parseXml(xml);
  const abstractOrdered = new Map<string, boolean>();
  for (const abs of findAll(doc, 'abstractNum')) {
    const absId = getAttr(abs, 'abstractNumId');
    if (!absId) continue;
    const lvl0 = findFirst(abs, 'lvl');
    const numFmt = lvl0 ? findFirst(lvl0, 'numFmt') : null;
    const fmtVal = (numFmt ? getAttr(numFmt, 'val') ?? '' : '').toLowerCase();
    const isOrdered = fmtVal !== '' && fmtVal !== 'bullet' && fmtVal !== 'none';
    abstractOrdered.set(absId, isOrdered);
  }

  for (const num of findAll(doc, 'num')) {
    const numId = getAttr(num, 'numId');
    const absRef = findFirst(num, 'abstractNumId');
    const absId = absRef ? getAttr(absRef, 'val') : undefined;
    if (numId && absId && abstractOrdered.has(absId)) {
      orderedByNumId.set(numId, abstractOrdered.get(absId) === true);
    }
  }
  return orderedByNumId;
}

function extractDocxParagraphText(p: XmlElement): string {
  let out = '';

  function walk(node: XmlElement): void {
    for (const child of node.children) {
      if (child.kind !== 'element') continue;
      const tag = child.localName;
      if (tag === 'pPr' || tag === 'del' || tag === 'instrText' || tag === 'fldSimple') {
        if (tag === 'fldSimple') walk(child);
        continue;
      }
      if (tag === 't') {
        out += elementText(child);
      } else if (tag === 'tab') {
        out += '\t';
      } else if (tag === 'br' || tag === 'cr') {
        out += '\n';
      } else if (tag === 'r' || tag === 'hyperlink' || tag === 'ins' || tag === 'smartTag' || tag === 'sdt' || tag === 'sdtContent') {
        walk(child);
      }
    }
  }

  walk(p);
  return out;
}

function collectDocxBodyItems(container: XmlElement, out: XmlElement[]): void {
  for (const child of childElements(container)) {
    if (child.localName === 'p' || child.localName === 'tbl') {
      out.push(child);
    } else if (child.localName === 'sdt') {
      const content = findFirst(child, 'sdtContent');
      if (content) collectDocxBodyItems(content, out);
    } else if (child.localName === 'sdtContent') {
      collectDocxBodyItems(child, out);
    }
  }
}

/** Parses a .docx ArrayBuffer into structured blocks and Markdown. */
export async function parseDocx(data: ArrayBuffer, fallbackTitle?: string): Promise<ParsedDocument> {
  const files = await readZip(data);
  const docXml = getZipText(files, 'word/document.xml');
  if (!docXml) {
    throw new OoxmlError('missing-part', 'Invalid DOCX archive: missing word/document.xml');
  }

  const styles = parseDocxStyles(files);
  const numbering = parseDocxNumbering(files);
  const coreTitle = extractCoreTitle(files);

  const xmlDoc = parseXml(docXml);
  const body = findFirst(xmlDoc, 'body') ?? xmlDoc;
  const bodyItems: XmlElement[] = [];
  collectDocxBodyItems(body, bodyItems);

  const blocks: Block[] = [];
  const mdChunks: Array<{ kind: 'list' | 'other'; text: string }> = [];
  let detectedTitle: string | undefined;
  const orderedCounters = new Map<string, number>();

  for (const item of bodyItems) {
    if (item.localName === 'p') {
      const rawText = extractDocxParagraphText(item);
      const pPr = childElements(item, 'pPr')[0];
      const pStyleEl = pPr ? findFirst(pPr, 'pStyle') : null;
      const styleId = pStyleEl ? getAttr(pStyleEl, 'val') ?? '' : '';
      const styleInfo: DocxStyleInfo = {
        ...detectStyleKind(styleId),
        ...(styleId ? styles.get(styleId) : undefined)
      };

      let headingLevel = styleInfo.headingLevel;
      if (headingLevel === undefined && pPr) {
        const outlineEl = findFirst(pPr, 'outlineLvl');
        if (outlineEl) {
          const lvl = Number.parseInt(getAttr(outlineEl, 'val') ?? '', 10);
          if (Number.isFinite(lvl) && lvl >= 0 && lvl <= 5) {
            headingLevel = lvl + 1;
          }
        }
      }

      const numPr = pPr ? findFirst(pPr, 'numPr') : null;
      const isCode = Boolean(styleInfo.isCode);
      const text = isCode ? rawText.replace(/\r\n/g, '\n').trimEnd() : rawText.replace(/[ \t]+/g, ' ').trim();
      if (!text) continue;

      if (headingLevel !== undefined) {
        orderedCounters.clear();
        const blockType: BlockType = headingLevel === 1 ? 'h1' : headingLevel === 2 ? 'h2' : 'h3';
        if ((headingLevel === 1 || styleInfo.isTitle) && !detectedTitle) {
          detectedTitle = text;
        }
        blocks.push({ type: blockType, text });
        const hashes = '#'.repeat(Math.min(6, Math.max(1, headingLevel)));
        mdChunks.push({ kind: 'other', text: `${hashes} ${text}` });
      } else if (numPr || styleInfo.isList) {
        const ilvlEl = numPr ? findFirst(numPr, 'ilvl') : null;
        const numIdEl = numPr ? findFirst(numPr, 'numId') : null;
        const ilvl = Math.max(0, Number.parseInt(ilvlEl ? getAttr(ilvlEl, 'val') ?? '0' : '0', 10) || 0);
        const numId = numIdEl ? getAttr(numIdEl, 'val') ?? '' : '';
        const isOrdered = numId ? numbering.get(numId) === true : false;
        const indent = '  '.repeat(Math.min(ilvl, 6));
        let marker = '- ';
        if (isOrdered) {
          const counterKey = `${numId}:${ilvl}`;
          const next = (orderedCounters.get(counterKey) ?? 0) + 1;
          orderedCounters.set(counterKey, next);
          marker = `${next}. `;
        }
        blocks.push({ type: 'li', text });
        mdChunks.push({ kind: 'list', text: `${indent}${marker}${text.replace(/\n+/g, ' ')}` });
      } else if (styleInfo.isQuote) {
        orderedCounters.clear();
        blocks.push({ type: 'quote', text });
        mdChunks.push({
          kind: 'other',
          text: text
            .split('\n')
            .map((line) => `> ${line}`)
            .join('\n')
        });
      } else if (isCode) {
        orderedCounters.clear();
        blocks.push({ type: 'pre', text });
        mdChunks.push({ kind: 'other', text: `\`\`\`\n${text}\n\`\`\`` });
      } else {
        orderedCounters.clear();
        blocks.push({ type: 'p', text });
        mdChunks.push({ kind: 'other', text });
      }
    } else if (item.localName === 'tbl') {
      orderedCounters.clear();
      const rows: string[][] = [];
      for (const tr of childElements(item, 'tr')) {
        const cells: string[] = [];
        for (const tc of childElements(tr, 'tc')) {
          const cellParagraphs = childElements(tc, 'p')
            .map((p) => extractDocxParagraphText(p).replace(/\s+/g, ' ').trim())
            .filter(Boolean);
          cells.push(cellParagraphs.join(' '));
        }
        if (cells.some((c) => c.length > 0)) {
          rows.push(cells);
        }
      }
      if (rows.length > 0) {
        const tableMd = formatGfmTable(rows);
        if (tableMd) {
          mdChunks.push({ kind: 'other', text: tableMd });
        }
        for (const row of rows) {
          const line = rowToBlockText(row);
          if (line) blocks.push({ type: 'p', text: line });
        }
      }
    }
  }

  let markdown = '';
  for (let i = 0; i < mdChunks.length; i++) {
    const chunk = mdChunks[i];
    if (i > 0) {
      const prev = mdChunks[i - 1];
      markdown += prev.kind === 'list' && chunk.kind === 'list' ? '\n' : '\n\n';
    }
    markdown += chunk.text;
  }

  const title =
    detectedTitle ||
    coreTitle ||
    fallbackTitle?.trim() ||
    blocks[0]?.text.slice(0, 80) ||
    'Untitled Document';

  return { title, markdown, blocks };
}

// ---------- PPTX Parser ----------

function extractDrawingParagraphText(p: XmlElement): string {
  let out = '';
  for (const child of childElements(p)) {
    const tag = child.localName;
    if (tag === 'r' || tag === 'fld') {
      for (const t of childElements(child, 't')) {
        out += elementText(t);
      }
    } else if (tag === 'br') {
      out += '\n';
    }
  }
  return out.replace(/[ \t]+/g, ' ').trim();
}

function isSlideBulletParagraph(p: XmlElement): boolean {
  const pPr = childElements(p, 'pPr')[0];
  if (!pPr) return false;
  if (findFirst(pPr, 'buNone')) return false;
  if (findFirst(pPr, 'buChar') || findFirst(pPr, 'buAutoNum')) return true;
  const lvl = Number.parseInt(getAttr(pPr, 'lvl') ?? '0', 10);
  return Number.isFinite(lvl) && lvl > 0;
}

interface SlideContent {
  title?: string;
  blocks: Block[];
  mdParts: string[];
  textLines: string[];
}

function collectSlideShapes(container: XmlElement, result: SlideContent): void {
  for (const child of childElements(container)) {
    const tag = child.localName;
    if (tag === 'sp') {
      const ph = findFirst(child, 'ph');
      const phType = (ph ? getAttr(ph, 'type') ?? '' : '').toLowerCase();
      if (phType === 'sldnum') continue;

      const isTitle = phType === 'title' || phType === 'ctrtitle';
      const isSubtitle = phType === 'subtitle';
      const txBody = childElements(child, 'txBody')[0];
      if (!txBody) continue;

      const paragraphs = childElements(txBody, 'p');
      for (const p of paragraphs) {
        const text = extractDrawingParagraphText(p);
        if (!text) continue;
        if (isTitle && !result.title) {
          result.title = text;
          result.blocks.push({ type: 'h2', text });
          result.mdParts.push(`## ${text}`);
          result.textLines.push(text);
        } else if (isTitle || isSubtitle) {
          result.blocks.push({ type: 'h3', text });
          result.mdParts.push(`### ${text}`);
          result.textLines.push(text);
        } else if (isSlideBulletParagraph(p)) {
          result.blocks.push({ type: 'li', text });
          result.mdParts.push(`- ${text.replace(/\n+/g, ' ')}`);
          result.textLines.push(text);
        } else {
          result.blocks.push({ type: 'p', text });
          result.mdParts.push(text);
          result.textLines.push(text);
        }
      }
    } else if (tag === 'grpSp') {
      collectSlideShapes(child, result);
    } else if (tag === 'graphicFrame') {
      for (const tbl of findAll(child, 'tbl')) {
        const rows: string[][] = [];
        for (const tr of childElements(tbl, 'tr')) {
          const cells: string[] = [];
          for (const tc of childElements(tr, 'tc')) {
            const txBody = findFirst(tc, 'txBody');
            const lines = txBody
              ? childElements(txBody, 'p')
                  .map((p) => extractDrawingParagraphText(p))
                  .filter(Boolean)
              : [];
            cells.push(lines.join(' '));
          }
          if (cells.some((c) => c.length > 0)) rows.push(cells);
        }
        if (rows.length > 0) {
          const tableMd = formatGfmTable(rows);
          if (tableMd) result.mdParts.push(tableMd);
          for (const row of rows) {
            const line = rowToBlockText(row);
            if (line) {
              result.blocks.push({ type: 'p', text: line });
              result.textLines.push(line);
            }
          }
        }
      }
    }
  }
}

/** Parses a .pptx ArrayBuffer into slide-ordered pages, blocks, and paginated Markdown. */
export async function parsePptx(data: ArrayBuffer, fallbackTitle?: string): Promise<ParsedDocument> {
  const files = await readZip(data);
  const slideEntries: Array<{ num: number; path: string }> = [];

  for (const path of files.keys()) {
    const match = path.match(/^ppt\/slides\/slide(\d+)\.xml$/i);
    if (match) {
      slideEntries.push({ num: Number.parseInt(match[1], 10), path });
    }
  }

  if (slideEntries.length === 0) {
    throw new OoxmlError('missing-part', 'Invalid PPTX archive: no slides found under ppt/slides/');
  }

  slideEntries.sort((a, b) => a.num - b.num);
  const coreTitle = extractCoreTitle(files);

  const pages: ParsedPage[] = [];
  const allBlocks: Block[] = [];
  const pageMarkdowns: string[] = [];
  let firstSlideTitle: string | undefined;

  for (let i = 0; i < slideEntries.length; i++) {
    const slideNum = i + 1;
    const xml = getZipText(files, slideEntries[i].path);
    if (!xml) continue;
    const doc = parseXml(xml);
    const spTree = findFirst(doc, 'spTree') ?? doc;
    const slide: SlideContent = { blocks: [], mdParts: [], textLines: [] };
    collectSlideShapes(spTree, slide);

    if (slideNum === 1 && slide.title) {
      firstSlideTitle = slide.title;
    }

    if (!slide.title) {
      const heading = `Slide ${slideNum}`;
      slide.blocks.unshift({ type: 'h2', text: heading });
      slide.mdParts.unshift(`## ${heading}`);
      if (slide.textLines.length === 0) {
        slide.textLines.push(heading);
      }
    }

    const slideMd = slide.mdParts.join('\n\n');
    const slideText = slide.textLines.join('\n');

    pages.push({
      page: slideNum,
      text: slideText,
      blocks: slide.blocks
    });
    allBlocks.push(...slide.blocks);
    pageMarkdowns.push(slideMd);
  }

  const title =
    firstSlideTitle ||
    coreTitle ||
    fallbackTitle?.trim() ||
    'Untitled Presentation';

  return {
    title,
    markdown: pageMarkdowns.join('\n\n---\n\n'),
    blocks: allBlocks,
    pageCount: pages.length,
    pages
  };
}

// ---------- XLSX Parser ----------

function columnLettersToIndex(letters: string): number {
  let idx = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    idx = idx * 26 + (upper.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseSharedStrings(files: Map<string, Uint8Array>): string[] {
  const xml = getZipText(files, 'xl/sharedStrings.xml');
  if (!xml) return [];
  const doc = parseXml(xml);
  const strings: string[] = [];
  for (const si of findAll(doc, 'si')) {
    const parts = findAll(si, 't').map((t) => elementText(t));
    strings.push(parts.join(''));
  }
  return strings;
}

interface SheetRef {
  name: string;
  path: string;
}

function resolveWorkbookSheets(files: Map<string, Uint8Array>): SheetRef[] {
  const relsMap = new Map<string, string>();
  const relsXml = getZipText(files, 'xl/_rels/workbook.xml.rels');
  if (relsXml) {
    const relsDoc = parseXml(relsXml);
    for (const rel of findAll(relsDoc, 'Relationship')) {
      const id = getAttr(rel, 'Id');
      const target = getAttr(rel, 'Target');
      if (id && target) {
        const normalized = normalizeZipPath(target);
        const fullPath = normalized.startsWith('xl/') ? normalized : `xl/${normalized}`;
        relsMap.set(id, fullPath);
      }
    }
  }

  const workbookXml = getZipText(files, 'xl/workbook.xml');
  if (workbookXml) {
    const wbDoc = parseXml(workbookXml);
    const refs: SheetRef[] = [];
    const sheets = findAll(wbDoc, 'sheet');
    for (let i = 0; i < sheets.length; i++) {
      const sheet = sheets[i];
      const name = getAttr(sheet, 'name')?.trim() || `Sheet${i + 1}`;
      const rId = getAttr(sheet, 'r:id') ?? getAttr(sheet, 'id');
      const targetPath = (rId && relsMap.get(rId)) || `xl/worksheets/sheet${i + 1}.xml`;
      if (getZipText(files, targetPath) !== null) {
        refs.push({ name, path: targetPath });
      }
    }
    if (refs.length > 0) return refs;
  }

  // Fallback: scan xl/worksheets/sheet*.xml in numeric order.
  const discovered: Array<{ num: number; path: string }> = [];
  for (const path of files.keys()) {
    const match = path.match(/^xl\/worksheets\/sheet(\d+)\.xml$/i);
    if (match) {
      discovered.push({ num: Number.parseInt(match[1], 10), path });
    }
  }
  discovered.sort((a, b) => a.num - b.num);
  return discovered.map((item) => ({ name: `Sheet${item.num}`, path: item.path }));
}

function extractWorksheetGrid(xml: string, sharedStrings: string[]): string[][] {
  const doc = parseXml(xml);
  const sheetData = findFirst(doc, 'sheetData') ?? doc;
  const rows: string[][] = [];

  for (const rowEl of childElements(sheetData, 'row')) {
    const cells: string[] = [];
    let nextCol = 0;

    for (const cellEl of childElements(rowEl, 'c')) {
      const ref = getAttr(cellEl, 'r');
      let colIdx = nextCol;
      if (ref) {
        const colMatch = ref.match(/^([A-Za-z]+)/);
        if (colMatch) {
          if (colMatch[1].length > 4) {
            throw new OoxmlError(
              'corrupted',
              `Worksheet column reference "${ref}" exceeds maximum supported columns (${MAX_XLSX_COLUMNS})`
            );
          }
          colIdx = columnLettersToIndex(colMatch[1]);
        }
      }
      if (!Number.isFinite(colIdx) || colIdx < 0 || colIdx >= MAX_XLSX_COLUMNS) {
        throw new OoxmlError(
          'corrupted',
          `Worksheet column index ${colIdx} exceeds maximum supported columns (${MAX_XLSX_COLUMNS})`
        );
      }
      nextCol = colIdx + 1;

      const cellType = getAttr(cellEl, 't') ?? '';
      let value = '';
      if (cellType === 's') {
        const vEl = findFirst(cellEl, 'v');
        const idx = Number.parseInt(vEl ? elementText(vEl).trim() : '', 10);
        value = Number.isFinite(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
      } else if (cellType === 'inlineStr') {
        const isEl = findFirst(cellEl, 'is');
        value = isEl ? findAll(isEl, 't').map((t) => elementText(t)).join('') : '';
      } else if (cellType === 'b') {
        const vEl = findFirst(cellEl, 'v');
        const raw = vEl ? elementText(vEl).trim() : '';
        value = raw === '1' ? 'TRUE' : raw === '0' ? 'FALSE' : raw;
      } else {
        const vEl = findFirst(cellEl, 'v');
        value = vEl ? elementText(vEl).trim() : '';
      }

      while (cells.length < colIdx) cells.push('');
      cells[colIdx] = value;
    }

    // Trim trailing empty cells in this row.
    while (cells.length > 0 && cells[cells.length - 1] === '') {
      cells.pop();
    }
    if (cells.length > 0) {
      rows.push(cells);
    }
  }

  return rows;
}

/** Parses an .xlsx ArrayBuffer into per-sheet Markdown tables and blocks. */
export async function parseXlsx(data: ArrayBuffer, fallbackTitle?: string): Promise<ParsedDocument> {
  const files = await readZip(data);
  const sheetRefs = resolveWorkbookSheets(files);
  if (sheetRefs.length === 0) {
    throw new OoxmlError('missing-part', 'Invalid XLSX archive: no worksheets found');
  }

  const sharedStrings = parseSharedStrings(files);
  const coreTitle = extractCoreTitle(files);

  const blocks: Block[] = [];
  const mdSections: string[] = [];
  const pages: ParsedPage[] = [];

  for (let i = 0; i < sheetRefs.length; i++) {
    const { name, path } = sheetRefs[i];
    const xml = getZipText(files, path);
    if (!xml) continue;
    const grid = extractWorksheetGrid(xml, sharedStrings);
    const sheetBlocks: Block[] = [{ type: 'h2', text: name }];
    const textLines: string[] = [name];

    const tableMd = formatGfmTable(grid);
    for (const row of grid) {
      const line = rowToBlockText(row);
      if (line) {
        sheetBlocks.push({ type: 'p', text: line });
        textLines.push(line);
      }
    }

    blocks.push(...sheetBlocks);
    mdSections.push(tableMd ? `## ${name}\n\n${tableMd}` : `## ${name}`);
    pages.push({
      page: i + 1,
      text: textLines.join('\n'),
      blocks: sheetBlocks
    });
  }

  const title =
    coreTitle ||
    fallbackTitle?.trim() ||
    sheetRefs[0]?.name ||
    'Untitled Spreadsheet';

  return {
    title,
    markdown: mdSections.join('\n\n'),
    blocks,
    pageCount: pages.length,
    pages
  };
}

// ---------- CSV Parser (RFC 4180) ----------

/** Parses RFC 4180 CSV text (quoted fields, escaped quotes, embedded commas and newlines). */
export function parseCsv(text: string, fallbackTitle?: string): ParsedDocument {
  const title = fallbackTitle?.trim() || 'Untitled CSV';
  const source = text.startsWith('\ufeff') ? text.slice(1) : text;
  if (!source.trim()) {
    return { title, markdown: '', blocks: [] };
  }

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const len = source.length;

  while (i < len) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && source[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i++;
        }
      } else {
        field += ch;
        i++;
      }
    } else {
      if (ch === '"' && field.length === 0) {
        inQuotes = true;
        i++;
      } else if (ch === ',') {
        row.push(field);
        field = '';
        i++;
      } else if (ch === '\r') {
        row.push(field);
        field = '';
        rows.push(row);
        row = [];
        i += i + 1 < len && source[i + 1] === '\n' ? 2 : 1;
      } else if (ch === '\n') {
        row.push(field);
        field = '';
        rows.push(row);
        row = [];
        i++;
      } else {
        field += ch;
        i++;
      }
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Filter out trailing/completely empty lines.
  const nonEmptyRows = rows.filter((r) => r.some((cell) => cell.trim().length > 0));
  if (nonEmptyRows.length === 0) {
    return { title, markdown: '', blocks: [] };
  }

  const markdown = formatGfmTable(nonEmptyRows);
  const blocks: Block[] = [];
  for (const r of nonEmptyRows) {
    const line = rowToBlockText(r);
    if (line) blocks.push({ type: 'p', text: line });
  }

  return { title, markdown, blocks };
}
