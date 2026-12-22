// Minimal lossless merge for classic-xref PDFs (the format used by People's Daily e-paper
// editions): copies every indirect object with remapped references, joins page objects under one
// new page tree, and writes a classic xref table. Streams are copied byte-for-byte.

interface XrefEntry {
  offset: number;
  gen: number;
  used: boolean;
}

interface ParsedPdfObject {
  body: string;
  stream: string;
}

interface ParsedPdf {
  objects: Map<number, ParsedPdfObject>;
}

const CHUNK = 0x8000;
const WS = new Set([0, 9, 10, 12, 13, 32]);

function bytesToBinary(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK) as unknown as number[]);
  }
  return out;
}

function binaryToBytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xff;
  return out;
}

function skipWhitespace(s: string, pos: number): number {
  while (pos < s.length && WS.has(s.charCodeAt(pos))) pos++;
  return pos;
}

function parseXrefTable(s: string): Map<number, XrefEntry> {
  const startxref = s.lastIndexOf('startxref');
  if (startxref < 0) throw new Error('PDF 缺少 startxref');
  let offset = Number.parseInt(s.slice(startxref + 9).trim(), 10);
  if (!Number.isFinite(offset) || offset < 0) throw new Error('PDF startxref 无效');
  const entries = new Map<number, XrefEntry>();
  for (let depth = 0; depth < 8 && offset > 0; depth++) {
    if (s.slice(offset, offset + 4) !== 'xref') throw new Error('PDF 使用不支持的交叉引用格式');
    let pos = offset + 4;
    let trailerPos = -1;
    while (true) {
      pos = skipWhitespace(s, pos);
      if (s.startsWith('trailer', pos)) {
        trailerPos = pos;
        break;
      }
      const head = /^(\d+)\s+(\d+)/.exec(s.slice(pos, pos + 64));
      if (!head) throw new Error('PDF xref 分段无效');
      pos += head[0].length;
      const start = Number(head[1]);
      const count = Number(head[2]);
      for (let i = 0; i < count; i++) {
        pos = skipWhitespace(s, pos);
        const entry = /^(\d{10})\s+(\d{5})\s+([nf])/.exec(s.slice(pos, pos + 32));
        if (!entry) throw new Error('PDF xref 条目无效');
        pos += entry[0].length;
        const num = start + i;
        if (!entries.has(num)) {
          entries.set(num, { offset: Number(entry[1]), gen: Number(entry[2]), used: entry[3] === 'n' });
        }
      }
    }
    const trailerEnd = s.indexOf('startxref', trailerPos);
    const trailer = s.slice(trailerPos, trailerEnd < 0 ? undefined : trailerEnd);
    const prev = /\/Prev\s+(\d+)/.exec(trailer);
    offset = prev ? Number(prev[1]) : 0;
  }
  return entries;
}

function parsePdf(bytes: Uint8Array): ParsedPdf {
  const s = bytesToBinary(bytes);
  const entries = parseXrefTable(s);
  const objects = new Map<number, ParsedPdfObject>();

  const resolveLength = (num: number): number => {
    const entry = entries.get(num);
    if (!entry?.used) throw new Error('PDF 流长度引用无效');
    const obj = /^\s*\d+\s+\d+\s+obj\b\s*(\d+)\b/.exec(s.slice(entry.offset, entry.offset + 256));
    if (!obj) throw new Error('PDF 流长度值无效');
    return Number(obj[1]);
  };

  for (const [num, entry] of entries) {
    if (!entry.used || entry.offset <= 0) continue;
    const header = /^(\d+)\s+(\d+)\s+obj\b/.exec(s.slice(entry.offset, entry.offset + 64));
    if (!header) throw new Error('PDF 对象头无效');
    const bodyStart = entry.offset + header[0].length;
    const endobjIndex = s.indexOf('endobj', bodyStart);
    const streamMatch = />>\s*stream(?:\r\n|\n|\r)/g;
    streamMatch.lastIndex = bodyStart;
    const streamHit = streamMatch.exec(s);
    if (streamHit && (endobjIndex < 0 || streamHit.index < endobjIndex)) {
      const dictEnd = streamHit.index + 2;
      const dict = s.slice(bodyStart, dictEnd);
      const lengthMatch = /\/Length\s+(\d+)(?:\s+(\d+)\s+R)?/.exec(dict);
      if (!lengthMatch) throw new Error('PDF 流缺少长度');
      const length = lengthMatch[2] ? resolveLength(Number(lengthMatch[1])) : Number(lengthMatch[1]);
      if (!Number.isFinite(length) || length < 0) throw new Error('PDF 流长度无效');
      const streamStart = streamHit.index + streamHit[0].length;
      if (streamStart + length > s.length) throw new Error('PDF 流数据不完整');
      const stream = s.slice(streamStart, streamStart + length);
      objects.set(num, { body: dict, stream });
    } else {
      if (endobjIndex < 0) throw new Error('PDF 对象缺少 endobj');
      objects.set(num, { body: s.slice(bodyStart, endobjIndex).replace(/\s+$/, ''), stream: '' });
    }
  }
  return { objects };
}

/** Rewrite indirect references outside strings/comments; stream payloads are never touched. */
function remapReferences(part: string, mapping: Map<number, number>): string {
  let out = '';
  let i = 0;
  while (i < part.length) {
    const ch = part[i];
    if (ch === '(') {
      let depth = 1;
      let j = i + 1;
      while (j < part.length && depth > 0) {
        if (part[j] === '\\') {
          j += 2;
          continue;
        }
        if (part[j] === '(') depth++;
        else if (part[j] === ')') depth--;
        j++;
      }
      out += part.slice(i, j);
      i = j;
      continue;
    }
    if (ch === '%') {
      let j = i;
      while (j < part.length && part[j] !== '\n' && part[j] !== '\r') j++;
      out += part.slice(i, j);
      i = j;
      continue;
    }
    if (ch === '<' && part[i + 1] === '<') {
      out += '<<';
      i += 2;
      continue;
    }
    if (ch === '>' && part[i + 1] === '>') {
      out += '>>';
      i += 2;
      continue;
    }
    if (ch === '<') {
      let j = i + 1;
      while (j < part.length && part[j] !== '>') j++;
      j = Math.min(part.length, j + 1);
      out += part.slice(i, j);
      i = j;
      continue;
    }
    if (ch >= '0' && ch <= '9') {
      const ref = /^(\d+)\s+(\d+)\s+R\b/.exec(part.slice(i, i + 48));
      if (ref) {
        const mapped = mapping.get(Number(ref[1]));
        if (mapped !== undefined) {
          out += `${mapped} 0 R`;
          i += ref[0].length;
          continue;
        }
      }
      let j = i;
      while (j < part.length && part[j] >= '0' && part[j] <= '9') j++;
      out += part.slice(i, j);
      i = j;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

export function mergePdfBytes(sources: Uint8Array[]): Uint8Array {
  if (sources.length === 0) throw new Error('没有可合并的 PDF');
  if (sources.length === 1) return sources[0];

  const outputObjects: Array<{ num: number; body: string; stream: string }> = [];
  const pageNums: number[] = [];
  let nextNum = 1;
  for (const source of sources) {
    const doc = parsePdf(source);
    const mapping = new Map<number, number>();
    for (const oldNum of doc.objects.keys()) mapping.set(oldNum, nextNum++);
    for (const [oldNum, obj] of doc.objects) {
      const num = mapping.get(oldNum)!;
      const body = remapReferences(obj.body, mapping);
      if (/\/Type\s*\/Page(?![a-zA-Z])/.test(body)) pageNums.push(num);
      outputObjects.push({ num, body, stream: obj.stream });
    }
  }
  if (pageNums.length === 0) throw new Error('PDF 中没有可合并的页面');

  const pagesNum = nextNum++;
  const catalogNum = nextNum++;
  const pageSet = new Set(pageNums);
  for (const obj of outputObjects) {
    if (pageSet.has(obj.num)) {
      obj.body = obj.body.replace(/\/Parent\s+\d+\s+\d+\s+R/g, `/Parent ${pagesNum} 0 R`);
    }
  }
  outputObjects.push({
    num: pagesNum,
    body: `<< /Type /Pages /Kids [${pageNums.map((num) => `${num} 0 R`).join(' ')}] /Count ${pageNums.length} >>`,
    stream: ''
  });
  outputObjects.push({
    num: catalogNum,
    body: `<< /Type /Catalog /Pages ${pagesNum} 0 R >>`,
    stream: ''
  });
  outputObjects.sort((a, b) => a.num - b.num);

  const chunks: Uint8Array[] = [];
  let pos = 0;
  const push = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? binaryToBytes(part) : part;
    chunks.push(bytes);
    pos += bytes.byteLength;
  };
  push('%PDF-1.7\n%\xE2\xE3\xCF\xD3\n');
  const offsets = new Array<number>(nextNum).fill(0);
  for (const obj of outputObjects) {
    offsets[obj.num] = pos;
    push(`${obj.num} 0 obj\n`);
    push(obj.body);
    if (obj.stream) {
      push('\nstream\n');
      push(binaryToBytes(obj.stream));
      push('\nendstream');
    }
    push('\nendobj\n');
  }
  const xrefOffset = pos;
  let xref = `xref\n0 ${nextNum}\n0000000000 65535 f \n`;
  for (let num = 1; num < nextNum; num++) {
    xref += `${String(offsets[num] ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  push(xref);
  push(`trailer\n<< /Size ${nextNum} /Root ${catalogNum} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const out = new Uint8Array(pos);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}