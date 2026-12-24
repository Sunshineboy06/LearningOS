import type { Block } from './types';
import { OoxmlError } from './ooxml';
import { cleanImportedTitle, repairGarbledText } from './text-garble';
import type { ParsedDocument, ParsedPage } from './ooxml';

const CFB_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const FATSECT = 0xfffffffd;
const DIFSECT = 0xfffffffc;
const MAX_REG_SECT = 0xfffffffa;
const MAX_STREAM_BYTES = 96 * 1024 * 1024;

function u16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function u32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function corrupt(message = 'Invalid PPT file'): OoxmlError {
  return new OoxmlError('corrupted', message);
}

interface DirectoryEntry {
  name: string;
  type: number;
  startSector: number;
  size: number;
}

interface CfbStreams {
  streams: Map<string, DirectoryEntry>;
}

function readCfbStreams(data: ArrayBuffer | Uint8Array): CfbStreams {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength < 512) throw corrupt();
  for (let i = 0; i < CFB_SIGNATURE.length; i++) {
    if (bytes[i] !== CFB_SIGNATURE[i]) throw corrupt();
  }
  const major = u16(bytes, 26);
  const sectorShift = u16(bytes, 30);
  const miniSectorShift = u16(bytes, 32);
  if (sectorShift < 7 || sectorShift > 16 || miniSectorShift < 3 || miniSectorShift > sectorShift) {
    throw corrupt();
  }
  const sectorSize = 1 << sectorShift;
  const miniSectorSize = 1 << miniSectorShift;
  const numFatSectors = u32(bytes, 44);
  const firstDirSector = u32(bytes, 48);
  const miniCutoff = u32(bytes, 56) || 4096;
  const firstMiniFatSector = u32(bytes, 60);
  const numMiniFatSectors = u32(bytes, 64);
  const firstDifatSector = u32(bytes, 68);
  const numDifatSectors = u32(bytes, 72);
  if (numFatSectors > 1_000_000 || numDifatSectors > 1_000_000) throw corrupt();

  const sector = (id: number): Uint8Array => {
    if (id > MAX_REG_SECT) throw corrupt();
    const start = (id + 1) * sectorSize;
    if (start < 0 || start + sectorSize > bytes.byteLength) throw corrupt();
    return bytes.subarray(start, start + sectorSize);
  };

  const fatSectorIds: number[] = [];
  for (let i = 0; i < 109; i++) {
    const id = u32(bytes, 76 + i * 4);
    if (id <= MAX_REG_SECT) fatSectorIds.push(id);
  }
  let difatSector = firstDifatSector;
  let difatSteps = 0;
  const entriesPerSector = sectorSize >>> 2;
  while (difatSector <= MAX_REG_SECT && difatSteps < numDifatSectors + 1024) {
    const slice = sector(difatSector);
    for (let i = 0; i < entriesPerSector - 1; i++) {
      const id = u32(slice, i * 4);
      if (id <= MAX_REG_SECT) fatSectorIds.push(id);
    }
    difatSector = u32(slice, (entriesPerSector - 1) * 4);
    difatSteps++;
  }
  const usedFatSectors = fatSectorIds.slice(0, numFatSectors);
  if (usedFatSectors.length === 0) throw corrupt();

  const fat = new Uint32Array(usedFatSectors.length * entriesPerSector);
  for (let s = 0; s < usedFatSectors.length; s++) {
    const slice = sector(usedFatSectors[s]);
    for (let i = 0; i < entriesPerSector; i++) {
      fat[s * entriesPerSector + i] = u32(slice, i * 4);
    }
  }

  const readChain = (
    start: number,
    maxBytes: number,
    source: (id: number) => Uint8Array
  ): Uint8Array => {
    if (start > MAX_REG_SECT) return new Uint8Array(0);
    const chunks: Uint8Array[] = [];
    const visited = new Set<number>();
    let id = start;
    let total = 0;
    while (id <= MAX_REG_SECT) {
      if (visited.has(id)) throw corrupt();
      visited.add(id);
      const chunk = source(id);
      chunks.push(chunk);
      total += chunk.byteLength;
      if (total > maxBytes) throw new OoxmlError('corrupted', 'PPT 文件过大，无法导入');
      const next = fat[id];
      if (next === undefined) throw corrupt();
      if (next === ENDOFCHAIN || next === FREESECT) break;
      if (next === FATSECT || next === DIFSECT || next > MAX_REG_SECT) throw corrupt();
      id = next;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  };

  const directoryBytes = readChain(firstDirSector, MAX_STREAM_BYTES, sector);
  const entries: DirectoryEntry[] = [];
  for (let offset = 0; offset + 128 <= directoryBytes.byteLength; offset += 128) {
    const nameLength = u16(directoryBytes, offset + 64);
    const type = directoryBytes[offset + 66];
    if (type === 0 || nameLength < 2 || nameLength > 64) continue;
    let name = '';
    for (let i = 0; i + 1 < nameLength; i += 2) {
      const code = u16(directoryBytes, offset + i);
      if (code === 0) break;
      name += String.fromCharCode(code);
    }
    if (!name) continue;
    const sizeLow = u32(directoryBytes, offset + 120);
    const sizeHigh = major >= 4 ? u32(directoryBytes, offset + 124) : 0;
    const size = sizeHigh * 0x100000000 + sizeLow;
    if (size > MAX_STREAM_BYTES) throw new OoxmlError('corrupted', 'PPT 文件过大，无法导入');
    entries.push({
      name,
      type,
      startSector: u32(directoryBytes, offset + 116),
      size
    });
  }

  const root = entries.find((entry) => entry.type === 5);
  const miniStream = root && root.size > 0
    ? readChain(root.startSector, MAX_STREAM_BYTES, sector).subarray(0, root.size)
    : new Uint8Array(0);
  const miniFatBytes = firstMiniFatSector <= MAX_REG_SECT
    ? readChain(firstMiniFatSector, MAX_STREAM_BYTES, sector)
    : new Uint8Array(0);
  void numMiniFatSectors;
  const miniFat = new Uint32Array(Math.floor(miniFatBytes.byteLength / 4));
  for (let i = 0; i < miniFat.length; i++) miniFat[i] = u32(miniFatBytes, i * 4);

  const readMiniChain = (start: number, size: number): Uint8Array => {
    const out = new Uint8Array(size);
    const visited = new Set<number>();
    let id = start;
    let written = 0;
    while (id <= MAX_REG_SECT && written < size) {
      if (visited.has(id)) throw corrupt();
      visited.add(id);
      const offset = id * miniSectorSize;
      if (offset + miniSectorSize > miniStream.byteLength) throw corrupt();
      const take = Math.min(miniSectorSize, size - written);
      out.set(miniStream.subarray(offset, offset + take), written);
      written += take;
      const next = miniFat[id];
      if (next === undefined || next === ENDOFCHAIN || next === FREESECT) break;
      if (next > MAX_REG_SECT) throw corrupt();
      id = next;
    }
    if (written < size) throw corrupt();
    return out;
  };

  const streamOf = (entry: DirectoryEntry): Uint8Array => {
    if (entry.size === 0) return new Uint8Array(0);
    if (entry.size < miniCutoff && entry.type !== 5) {
      return readMiniChain(entry.startSector, entry.size);
    }
    return readChain(entry.startSector, MAX_STREAM_BYTES, sector).subarray(0, entry.size);
  };

  const streams = new Map<string, DirectoryEntry>();
  for (const entry of entries) {
    if (entry.type !== 2) continue;
    streams.set(entry.name.toLowerCase(), entry);
  }
  const powerPointEntry = streams.get('powerpoint document');
  if (!powerPointEntry) {
    if (streams.has('encryptedpackage') || streams.has('encryptioninfo')) {
      throw new OoxmlError('missing-part', '这个 PPT 有密码保护，暂时无法读取');
    }
    throw new OoxmlError('missing-part', 'Invalid PPT file: PowerPoint Document stream not found');
  }
  // Keep the raw stream bytes alongside the directory entry for callers that read once.
  (powerPointEntry as DirectoryEntry & { bytes?: Uint8Array }).bytes = streamOf(powerPointEntry);
  return { streams };
}

const PPT_RECORD_CONTAINER_VER = 0xf;
const RT_DOCUMENT = 1000;
const RT_SLIDE = 1006;
const RT_SLIDE_LIST_WITH_TEXT = 4080;
const RT_SLIDE_PERSIST_ATOM = 1011;
const RT_TEXT_HEADER_ATOM = 3999;
const RT_TEXT_CHARS_ATOM = 4000;
const RT_TEXT_BYTES_ATOM = 4008;
const RT_CSTRING = 4026;

interface PptRecord {
  ver: number;
  instance: number;
  type: number;
  dataStart: number;
  end: number;
}

interface LegacyParagraph {
  text: string;
  heading: boolean;
}

interface LegacySlide {
  paragraphs: LegacyParagraph[];
}

function* readRecords(bytes: Uint8Array, start: number, end: number): Generator<PptRecord> {
  let pos = start;
  while (pos + 8 <= end) {
    const verInstance = u16(bytes, pos);
    const type = u16(bytes, pos + 2);
    const length = u32(bytes, pos + 4);
    const dataStart = pos + 8;
    const recordEnd = dataStart + length;
    if (recordEnd < dataStart || recordEnd > end) break;
    yield { ver: verInstance & 0x0f, instance: verInstance >>> 4, type, dataStart, end: recordEnd };
    pos = recordEnd;
  }
}

function decodeTextRecord(bytes: Uint8Array, record: PptRecord): string {
  if (record.type === RT_TEXT_CHARS_ATOM || record.type === RT_CSTRING) {
    const length = Math.min(record.end - record.dataStart, 4 * 1024 * 1024);
    let text = '';
    for (let i = 0; i + 1 < length; i += 2) {
      const code = u16(bytes, record.dataStart + i);
      if (code === 0) break;
      text += String.fromCharCode(code);
    }
    return text;
  }
  if (record.type === RT_TEXT_BYTES_ATOM) {
    const raw = bytes.subarray(record.dataStart, Math.min(record.end, record.dataStart + 4 * 1024 * 1024));
    try {
      return new TextDecoder('windows-1252').decode(raw);
    } catch {
      let text = '';
      for (const byte of raw) text += String.fromCharCode(byte);
      return text;
    }
  }
  return '';
}

function splitParagraphs(raw: string): string[] {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u000b\u000c]/g, '\n')
    .replace(/[\u0000-\u0008\u000e-\u001f]/g, ' ')
    .split('\n')
    .map((line) => repairGarbledText(line).text.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);
}

function collectSlideTexts(bytes: Uint8Array, start: number, end: number, slides: LegacySlide[]): void {
  let current: LegacySlide | null = null;
  let pendingHeading: boolean | null = null;
  const walk = (from: number, to: number, depth: number): void => {
    if (depth > 64) return;
    for (const record of readRecords(bytes, from, to)) {
      if (record.ver === PPT_RECORD_CONTAINER_VER) {
        walk(record.dataStart, record.end, depth + 1);
        continue;
      }
      if (record.type === RT_SLIDE_PERSIST_ATOM) {
        current = { paragraphs: [] };
        slides.push(current);
        pendingHeading = null;
        continue;
      }
      if (record.type === RT_TEXT_HEADER_ATOM && record.end - record.dataStart >= 4) {
        const textType = u32(bytes, record.dataStart);
        pendingHeading = textType === 0 || textType === 3;
        continue;
      }
      if (
        record.type === RT_TEXT_CHARS_ATOM ||
        record.type === RT_TEXT_BYTES_ATOM ||
        record.type === RT_CSTRING
      ) {
        const text = decodeTextRecord(bytes, record);
        const paragraphs = splitParagraphs(text);
        if (current && paragraphs.length > 0) {
          const heading = pendingHeading === true;
          paragraphs.forEach((paragraph, index) => {
            current!.paragraphs.push({ text: paragraph, heading: heading && index === 0 });
          });
        }
        pendingHeading = null;
      }
    }
  };
  walk(start, end, 0);
}

function findSlideListWithText(bytes: Uint8Array, start: number, end: number): PptRecord | null {
  let found: PptRecord | null = null;
  const walk = (from: number, to: number, depth: number): void => {
    if (found || depth > 64) return;
    for (const record of readRecords(bytes, from, to)) {
      if (
        record.type === RT_SLIDE_LIST_WITH_TEXT &&
        record.instance === 0 &&
        record.ver === PPT_RECORD_CONTAINER_VER
      ) {
        found = record;
        return;
      }
      if (record.ver === PPT_RECORD_CONTAINER_VER) walk(record.dataStart, record.end, depth + 1);
      if (found) return;
    }
  };
  walk(start, end, 0);
  return found;
}

function findSlideContainers(bytes: Uint8Array, start: number, end: number): LegacySlide[] {
  const slides: LegacySlide[] = [];
  const walk = (from: number, to: number, depth: number): void => {
    if (depth > 64) return;
    for (const record of readRecords(bytes, from, to)) {
      if (record.type === RT_SLIDE && record.ver === PPT_RECORD_CONTAINER_VER) {
        const paragraphs: LegacyParagraph[] = [];
        const inner = (s: number, e: number, d: number): void => {
          if (d > 64) return;
          for (const rec of readRecords(bytes, s, e)) {
            if (rec.ver === PPT_RECORD_CONTAINER_VER) {
              inner(rec.dataStart, rec.end, d + 1);
              continue;
            }
            if (rec.type === RT_TEXT_CHARS_ATOM || rec.type === RT_TEXT_BYTES_ATOM || rec.type === RT_CSTRING) {
              for (const line of splitParagraphs(decodeTextRecord(bytes, rec))) {
                paragraphs.push({ text: line, heading: paragraphs.length === 0 });
              }
            }
          }
        };
        inner(record.dataStart, record.end, 0);
        slides.push({ paragraphs });
        continue;
      }
      if (record.ver === PPT_RECORD_CONTAINER_VER) walk(record.dataStart, record.end, depth + 1);
    }
  };
  walk(start, end, 0);
  return slides;
}

function extractSlides(documentBytes: Uint8Array): LegacySlide[] {
  const root = readRecords(documentBytes, 0, documentBytes.byteLength);
  let documentRecord: PptRecord | null = null;
  for (const record of root) {
    if (record.type === RT_DOCUMENT && record.ver === PPT_RECORD_CONTAINER_VER) {
      documentRecord = record;
      break;
    }
  }
  const start = documentRecord ? documentRecord.dataStart : 0;
  const end = documentRecord ? documentRecord.end : documentBytes.byteLength;
  const slideList = findSlideListWithText(documentBytes, start, end);
  const slides: LegacySlide[] = [];
  if (slideList) {
    collectSlideTexts(documentBytes, slideList.dataStart, slideList.end, slides);
  }
  if (slides.length > 0) return slides;
  return findSlideContainers(documentBytes, start, end);
}

/** Extracts slide text from a legacy PowerPoint 97-2003 (.ppt) binary into paginated Markdown. */
export function parsePpt(data: ArrayBuffer | Uint8Array, fallbackTitle?: string): ParsedDocument {
  const { streams } = readCfbStreams(data);
  const entry = streams.get('powerpoint document') as (DirectoryEntry & { bytes?: Uint8Array }) | undefined;
  const documentBytes = entry?.bytes;
  if (!documentBytes) throw new OoxmlError('missing-part', 'Invalid PPT file');
  const slides = extractSlides(documentBytes);
  if (slides.length === 0) {
    throw new OoxmlError('empty', '文档中没有可提取的文字');
  }

  const pages: ParsedPage[] = [];
  const allBlocks: Block[] = [];
  const pageMarkdowns: string[] = [];
  let firstTitle: string | undefined;

  slides.forEach((slide, index) => {
    const slideNum = index + 1;
    const paragraphs = slide.paragraphs;
    const titleIndex = paragraphs.findIndex((p) => p.heading);
    const heading = titleIndex >= 0 ? paragraphs[titleIndex].text : `Slide ${slideNum}`;
    if (!firstTitle && titleIndex >= 0) firstTitle = heading;
    const body = paragraphs.filter((_, i) => i !== titleIndex).map((p) => p.text);

    const blocks: Block[] = [{ type: 'h2', text: heading }];
    const mdParts: string[] = [`## ${heading}`];
    const textLines: string[] = [heading];
    for (const line of body) {
      blocks.push({ type: 'p', text: line });
      mdParts.push(line);
      textLines.push(line);
    }
    pages.push({ page: slideNum, text: textLines.join('\n'), blocks });
    allBlocks.push(...blocks);
    pageMarkdowns.push(mdParts.join('\n\n'));
  });

  return {
    title: cleanImportedTitle([firstTitle, fallbackTitle], 'Untitled Presentation'),
    markdown: pageMarkdowns.join('\n\n---\n\n'),
    blocks: allBlocks,
    pageCount: pages.length,
    pages
  };
}
