import type { Block } from '../types';

export interface PdfTextItem {
  str: string;
  transform: readonly number[];
  width: number;
  height: number;
}

export interface PdfTextPage {
  width: number;
  height: number;
  items: readonly PdfTextItem[];
  /** pdf.js viewport matrix. Fixtures without a matrix use the PDF bottom-left origin. */
  viewport?: readonly number[];
}

interface Line {
  text: string;
  x: number;
  right: number;
  y: number;
  size: number;
}

interface Row {
  y: number;
  size: number;
  parts: Line[];
}

const REFERENCES = /^(?:(?:[ivxlcdm]+|\d+)[.)]?\s+)?(?:references|bibliography)[.:]?$/i;
const PAGE_NUMBER = /^(?:page\s+)?[-–—]?\s*\d+(?:\s+of\s+\d+)?\s*[-–—]?$/i;

function median(values: number[], fallback: number): number {
  return values.length ? values.sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)] : fallback;
}

function makePart(item: PdfTextItem, page: PdfTextPage): Line | undefined {
  const [a, b, c, d, left, baseline] = item.transform;
  const [va, vb, vc, vd, ve, vf] = page.viewport ?? [1, 0, 0, -1, 0, page.height];
  if (!item.str.trim() || !Number.isFinite(left) || !Number.isFinite(baseline)) return;

  const horizontal = a * va + b * vc;
  const vertical = a * vb + b * vd;
  // Ignore text printed sideways relative to the reading orientation.
  if (Math.abs(vertical) > Math.abs(horizontal)) return;

  const size = Math.hypot(c * va + d * vc, c * vb + d * vd) || item.height || 10;
  const x = va * left + vc * baseline + ve;
  const y = vb * left + vd * baseline + vf;
  return { text: item.str, x, y, size, right: x + item.width };
}

function buildRows(page: PdfTextPage): Row[] {
  const parts = page.items
    .map((item) => makePart(item, page))
    .filter((part): part is Line => part !== undefined)
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Row[] = [];
  for (const part of parts) {
    const last = rows.at(-1);
    if (last && part.y - last.y <= Math.max(1, Math.min(last.size, part.size) * 0.33)) {
      last.parts.push(part);
      last.size = Math.max(last.size, part.size);
    } else {
      rows.push({ y: part.y, size: part.size, parts: [part] });
    }
  }
  for (const row of rows) row.parts.sort((a, b) => a.x - b.x);
  return rows;
}

function joinParts(parts: Line[], y: number): Line {
  const first = parts[0];
  let last = first;
  let text = first.text;
  for (const part of parts.slice(1)) {
    if (part.x - last.right > Math.min(last.size, part.size) * 0.16) text += ' ';
    text += part.text;
    last = part;
  }
  return {
    text: text.replace(/\s+/g, ' ').trim(),
    x: first.x,
    right: parts.reduce((right, part) => Math.max(right, part.right), first.right),
    y,
    size: median(parts.map((part) => part.size), first.size)
  };
}

function splitRow(row: Row, separator: number): [Line, Line] | null {
  let right = 0;
  while (right < row.parts.length && row.parts[right].x < separator) right++;
  if (!right || right === row.parts.length) return null;

  const left = row.parts.slice(0, right);
  const rightParts = row.parts.slice(right);
  const previous = left.at(-1)!;
  const next = rightParts[0];
  const gap = next.x - previous.right;
  if (previous.right > separator + 1 || gap < Math.min(previous.size, next.size) * 0.9) return null;
  return [joinParts(left, row.y), joinParts(rightParts, row.y)];
}

function detectColumns(rows: Row[], width: number, bodySize: number): { separator: number; top: number } | undefined {
  const nearMiddle = (part: Line) => part.x > width * 0.46 && part.x < width * 0.64;
  const candidates = new Map<number, number>();
  for (const { parts } of rows) {
    const start = parts.find((part, index) => nearMiddle(part) && (
      index === 0 || part.x - parts[index - 1].right >= bodySize
    ));
    if (start) {
      const anchor = Math.floor(start.x / 3) * 3;
      candidates.set(anchor, (candidates.get(anchor) ?? 0) + 1);
    }
  }

  let best: { separator: number; top: number; score: number } | undefined;
  for (const [anchor, frequency] of candidates) {
    if (frequency < 2) continue;
    const separator = anchor - Math.max(2, bodySize * 0.3);
    const left: Line[] = [];
    const right: Line[] = [];
    let spanning = 0;
    let paired = 0;

    for (const row of rows) {
      const line = joinParts(row.parts, row.y);
      const split = splitRow(row, separator);
      if (split && Math.abs(split[1].x - anchor) < bodySize * 1.8) {
        left.push(split[0]);
        right.push(split[1]);
        paired++;
      } else if (line.size > bodySize * 1.3) {
        continue;
      } else if (line.right <= separator + 1 && line.x < width * 0.42) {
        left.push(line);
      } else if (line.x >= separator && Math.abs(line.x - anchor) < bodySize * 1.8) {
        right.push(line);
      } else if (line.x < separator && line.right > separator) {
        spanning++;
      }
    }

    const columns = Math.min(left.length, right.length);
    if (columns < 2 || spanning > columns * 2) continue;
    const top = Math.max(left[0].y, right[0].y);
    const bottom = Math.min(left.at(-1)!.y, right.at(-1)!.y);
    if (top > bottom + bodySize * 1.5) continue;
    const score = columns + paired - spanning;
    if (!best || score > best.score) best = { separator, top: Math.min(left[0].y, right[0].y), score };
  }
  return best;
}

function orderSections(rows: Row[], width: number, bodySize: number): Line[][] {
  const columns = detectColumns(rows, width, bodySize);
  if (!columns) return [rows.map(({ parts, y }) => joinParts(parts, y))];
  const { separator, top } = columns;

  const sections: Line[][] = [];
  let left: Line[] = [];
  let right: Line[] = [];
  let spanning: Line[] = [];
  function flushColumns() {
    if (left.length) sections.push(left);
    if (right.length) sections.push(right);
    left = [];
    right = [];
  }
  function flushSpanning() {
    if (spanning.length) sections.push(spanning);
    spanning = [];
  }

  for (const row of rows) {
    const line = joinParts(row.parts, row.y);
    const split = splitRow(row, separator);
    const crossesGutter = line.x < separator && line.right > separator + 1;
    const beforeColumns = line.y < top && line.size > bodySize * 1.3;
    if (!split && (crossesGutter || beforeColumns)) {
      flushColumns();
      spanning.push(line);
    } else {
      flushSpanning();
      if (split) {
        left.push(split[0]);
        right.push(split[1]);
      } else {
        (line.x < separator ? left : right).push(line);
      }
    }
  }

  flushColumns();
  flushSpanning();
  return sections;
}

function marginKey(row: Row, height: number): string | undefined {
  const region = row.y <= height * 0.1 ? 'top' : row.y >= height * 0.9 ? 'bottom' : '';
  if (!region) return;
  const { text } = joinParts(row.parts, row.y);
  if (PAGE_NUMBER.test(text)) return 'page-number';
  return region + ':' + text.toLowerCase().replace(/\d+/g, '#');
}

function appendLine(text: string, next: string): string {
  if (/[a-z][-\u00ad]$/i.test(text) && /^[a-z]/.test(next)) {
    const lastWord = text.match(/\S+$/)?.[0] ?? '';
    const nextWord = next.match(/^\S+/)?.[0] ?? '';
    const compound = lastWord.slice(0, -1).includes('-') || nextWord.includes('-');
    return (compound && text.endsWith('-') ? text : text.slice(0, -1)) + next;
  }
  return text + ' ' + next;
}

function paragraphs(
  lines: Line[],
  blocks: Block[],
  inReferences: boolean,
  titleLine: Line | undefined
): boolean {
  const typicalSize = median(lines.map((line) => line.size), 10);
  const lineGaps = lines.slice(1).map((line, i) => line.y - lines[i].y);
  const pitch = median(lineGaps.filter((gap) => gap > 0 && gap <= typicalSize * 2), typicalSize * 1.25);
  const indent = Math.max(5, typicalSize * 0.75);
  let previous: Line | undefined;
  let paragraph = '';

  function flush() {
    const text = paragraph.replace(/\u00ad/g, '');
    if (text) blocks.push({ type: 'p', text });
    paragraph = '';
  }

  for (const line of lines) {
    if (REFERENCES.test(line.text) || titleLine && line.x === titleLine.x && line.y === titleLine.y && line.text === titleLine.text) {
      flush();
      if (REFERENCES.test(line.text)) {
        blocks.push({ type: 'h2', text: line.text });
        inReferences = true;
      } else {
        blocks.push({ type: 'h1', text: line.text });
      }
      previous = undefined;
      continue;
    }
    if (previous && (line.y - previous.y > Math.max(typicalSize * 1.55, pitch * 1.4)
      || (inReferences ? previous.x - line.x : line.x - previous.x) > indent)) {
      flush();
    }
    paragraph = paragraph ? appendLine(paragraph, line.text) : line.text;
    previous = line;
  }
  flush();
  return inReferences;
}

/** Reconstruct plain-text blocks from pdf.js coordinates without a browser or a worker. */
export function reconstructPdf(pages: readonly PdfTextPage[]): { blocks: Block[]; title?: string } {
  const rowsByPage = pages.map(buildRows);
  const runs = new Map<string, number>();
  rowsByPage.forEach((rows, index) => {
    const keys = new Set(rows.map((row) => marginKey(row, pages[index].height)));
    for (const key of keys) if (key) runs.set(key, (runs.get(key) ?? 0) + 1);
  });

  const blocks: Block[] = [];
  let title: string | undefined;
  let inReferences = false;
  for (const [index, page] of pages.entries()) {
    const rows = rowsByPage[index].filter((row) => {
      const key = marginKey(row, page.height);
      return key !== 'page-number' && (!key || (runs.get(key) ?? 0) < 2);
    });
    const bodySize = median(rows.map((row) => row.size), 10);
    const sections = orderSections(rows, page.width, bodySize);
    const titleLine = blocks.length ? undefined : sections.flat().slice(0, 8).find((line) =>
      line.y < page.height * 0.45 && line.size >= Math.max(15, bodySize * 1.2)
      && !REFERENCES.test(line.text));
    if (titleLine) title = titleLine.text;
    for (const section of sections) inReferences = paragraphs(section, blocks, inReferences, titleLine);
  }
  return { blocks, title };
}
