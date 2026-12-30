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

interface DraftBlock {
  type: Block['type'];
  lines: Line[];
}

const REFERENCES = /^(?:(?:[ivxlcdm]+|\d+)[.)]?\s+)?(?:references|bibliography)[.:]?$/i;
const PAGE_NUMBER = /^(?:page\s+)?[-–—]?\s*\d+(?:\s+of\s+\d+)?\s*[-–—]?$/i;
const FIGURE = /^fig(?:ure)?\.?\s+\d+[a-z]?[.:]/i;
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;
const WORD_PARTS = /[A-Za-z]{2,}/g;
type IsWord = (word: string) => boolean | Promise<boolean>;

function median(values: number[], fallback: number): number {
  return values.length ? values.sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)] : fallback;
}

function makePart(item: PdfTextItem, page: PdfTextPage): Line | undefined {
  const [a, b, c, d, left, baseline] = item.transform;
  const [va, vb, vc, vd, ve, vf] = page.viewport ?? [1, 0, 0, -1, 0, page.height];
  const text = item.str.replace(CONTROL, ' ');
  if (!text.trim() || !Number.isFinite(left) || !Number.isFinite(baseline)) return;

  const horizontal = a * va + b * vc;
  const vertical = a * vb + b * vd;
  // Ignore text printed sideways relative to the reading orientation.
  if (Math.abs(vertical) > Math.abs(horizontal)) return;

  const size = Math.hypot(c * va + d * vc, c * vb + d * vd) || item.height || 10;
  const x = va * left + vc * baseline + ve;
  const y = vb * left + vd * baseline + vf;
  return { text, x, y, size, right: x + item.width };
}

// Keys come from Unicode compatibility decompositions, including the mathematical minus.
function scriptMap(glyphs: string) {
  return new Map(Array.from(glyphs, glyph => [glyph.normalize('NFKC'), glyph]));
}
const superscripts = scriptMap('⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂᵅᵝᵞᵟᵋᶿᶥᶲᵠᵡ');
const subscripts = scriptMap('₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓᵦᵧᵨᵩᵪ');

function scriptText(text: string, above: boolean): string {
  const alphabet = above ? superscripts : subscripts;
  let converted = '';
  for (const char of text) {
    const glyph = alphabet.get(char === '-' ? '−' : char);
    if (!glyph) return (above ? '^(' : '_(') + text + ')';
    converted += glyph;
  }
  return converted;
}

// Work on viewport coordinates before row grouping. Keep the base's baseline and
// size so scripts cannot change the typical line pitch or column evidence.
function attachScripts(parts: Line[], height: number): Line[] {
  const anchors = new Map<Line, Line>();
  for (const [index, base] of parts.entries()) {
    const radius = base.size * 0.7;
    for (const direction of [-1, 1]) {
      for (let i = index + direction; i >= 0 && i < parts.length; i += direction) {
        const part = parts[i];
        const offset = Math.abs(base.y - part.y);
        if (offset > radius) break;
        if (offset < base.size * 0.2 || part.size > base.size * 0.8) continue;
        const gap = part.x - base.right;
        if (gap < -base.size * 0.1 || gap > base.size * 0.3) continue;
        const text = part.text.trim();
        if (/\s/.test(text) || text.length > 16) continue;
        // A note label at the foot of the page or a running page number is not an exponent.
        if (/^(?:\d+|[†‡*])$/.test(text)) {
          if (part.y >= height * 0.84 || part.y <= height * 0.1 || /[.!?。！？]$/.test(base.text.trimEnd())) continue;
        }
        const old = anchors.get(part);
        if (!old || Math.abs(gap) < Math.abs(part.x - old.right)) anchors.set(part, base);
      }
    }
  }
  // Resolve a nested exponent before its parent, so neither fragment disappears.
  for (const [part, base] of [...anchors].sort(([a], [b]) => a.size - b.size || a.x - b.x)) {
    base.text = base.text.trimEnd() + scriptText(part.text.trim(), part.y < base.y);
    base.right = Math.max(base.right, part.right);
  }
  return parts.filter(part => !anchors.has(part));
}

function buildRows(page: PdfTextPage): Row[] {
  const parts = page.items
    .map((item) => makePart(item, page))
    .filter((part): part is Line => part !== undefined)
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: Row[] = [];
  for (const part of attachScripts(parts, page.height)) {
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
  const next = rightParts[0];
  const leftEdge = Math.max(...left.map((part) => part.right));
  const gap = next.x - leftEdge;
  if (leftEdge > separator + 1 || gap < Math.min(row.size, next.size) * 0.9) return null;
  return [joinParts(left, row.y), joinParts(rightParts, row.y)];
}

function prose(line: Line): boolean {
  return (line.text.match(WORD_PARTS)?.length ?? 0) >= 3;
}

function detectGutter(rows: Row[], lines: Line[], width: number, bodySize: number): number | undefined {
  let best: { x: number; score: number } | undefined;
  const proseRows = lines.map(prose);
  // A right-hand line can begin at an indented position. Score the gaps, not those starts.
  for (let step = -8; step <= 8; step++) {
    const x = width * (0.5 + step * 0.008);
    const left: Line[] = [];
    const right: Line[] = [];
    let spanning = 0;
    let paired = 0;
    for (const [index, row] of rows.entries()) {
      const line = lines[index];
      const split = splitRow(row, x);
      if (split) {
        const leftProse = prose(split[0]);
        const rightProse = prose(split[1]);
        if (leftProse) left.push(split[0]);
        if (rightProse) right.push(split[1]);
        if (leftProse && rightProse) paired++;
      } else if (proseRows[index]) {
        if (line.right <= x + 1) left.push(line);
        else if (line.x >= x) right.push(line);
        else spanning++;
      }
    }
    const support = Math.min(left.length, right.length);
    if (support < 2 || spanning > support * 1.7) continue;
    const overlapStart = Math.max(left[0].y, right[0].y);
    const overlapEnd = Math.min(left.at(-1)!.y, right.at(-1)!.y);
    if (overlapStart > overlapEnd + bodySize) continue;
    const score = support + paired * 0.25 - spanning - Math.abs(step) * 0.05;
    if (score > 0 && (!best || score > best.score)) best = { x, score };
  }
  return best?.x;
}

function titleRows(rows: Row[], height: number, width: number, bodySize: number): Row[] {
  const candidates = rows.map((row) => joinParts(row.parts, row.y));
  const largest = candidates.reduce((best, line, i) => {
    if (line.y > height * 0.45 || line.size < Math.max(12, bodySize * 1.16) ||
      !/[A-Za-z]{3}/.test(line.text) || /^(?:abstract|references|bibliography)$/i.test(line.text)) return best;
    return best < 0 || line.size > candidates[best].size ? i : best;
  }, -1);
  if (largest < 0) return [];
  const title = candidates[largest];
  const middle = (title.x + title.right) / 2;
  const continuation = (line: Line, previous: Line) =>
    Math.abs(line.size - title.size) <= title.size * 0.06 &&
    Math.abs(line.y - previous.y) <= title.size * 1.85 &&
    Math.abs((line.x + line.right) / 2 - middle) <= width * 0.12;
  let start = largest;
  let end = largest;
  while (start > 0 && continuation(candidates[start - 1], candidates[start])) start--;
  while (end + 1 < candidates.length && continuation(candidates[end + 1], candidates[end])) end++;
  return rows.slice(start, end + 1);
}

// Each band is a full-width stretch or a pair of independently flowing columns.
function orderBands(rows: Row[], width: number, bodySize: number, firstPage: boolean): Line[][][] {
  const lines = rows.map(({ parts, y }) => joinParts(parts, y));
  const separator = detectGutter(rows, lines, width, bodySize);
  if (separator === undefined) return [[lines]];
  const contentWidth = lines.reduce((edge, line) => Math.max(edge, line.right), 0) -
    lines.reduce((edge, line) => Math.min(edge, line.x), width);
  const bands: Line[][][] = [];
  // Author grids above the abstract are front matter, even when they have a gutter.
  let abstractStart = firstPage
    ? rows.findIndex((row, index) => /^abstract$/i.test(splitRow(row, separator)?.[0].text ?? lines[index].text))
    : -1;
  while (abstractStart > 0 && lines[abstractStart - 1].size < bodySize * 0.82 &&
    !prose(lines[abstractStart - 1]) &&
    lines[abstractStart].y - lines[abstractStart - 1].y < bodySize * 2) abstractStart--;
  if (abstractStart > 0) bands.push([lines.slice(0, abstractStart)]);
  let left: Line[] = [];
  let right: Line[] = [];
  let spanning: Line[] = [];
  function flushColumns() {
    if (left.length || right.length) bands.push([left, right]);
    left = [];
    right = [];
  }
  function flushSpanning() {
    if (spanning.length) bands.push([spanning]);
    spanning = [];
  }
  for (const [index, row] of rows.entries()) {
    if (index < abstractStart) continue;
    const line = lines[index];
    const split = splitRow(row, separator);
    const crossesGutter = line.x < separator && line.right > separator &&
      line.right - line.x > contentWidth / 2;
    if (!split && crossesGutter) {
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
  return bands;
}
function marginKey(row: Row, height: number): string | undefined {
  const region = row.y <= height * 0.1 ? 'top' : row.y >= height * 0.9 ? 'bottom' : '';
  if (!region) return;
  const { text } = joinParts(row.parts, row.y);
  if (PAGE_NUMBER.test(text)) return 'page-number';
  return region + ':' + text.toLowerCase().replace(/\d+/g, '#');
}

function paragraphs(lines: Line[], state: { references: boolean }): DraftBlock[] {
  const blocks: DraftBlock[] = [];
  const typicalSize = median(lines.map((line) => line.size), 10);
  const lineGaps = lines.slice(1).map((line, i) => line.y - lines[i].y);
  // Label rows share their baseline with the first content line, so measure pitch only between
  // lines that start at the same column; otherwise row gaps shrink below the paragraph threshold.
  const columnPitch = lines
    .slice(1)
    .map((line, i) => ({ gap: line.y - lines[i].y, sameColumn: Math.abs(line.x - lines[i].x) <= typicalSize }))
    .filter(({ gap, sameColumn }) => sameColumn && gap > 0 && gap <= typicalSize * 2)
    .map(({ gap }) => gap);
  const pitch = median(columnPitch.length ? columnPitch : lineGaps.filter((gap) => gap > 0 && gap <= typicalSize * 2), typicalSize * 1.25);
  const indent = Math.max(5, typicalSize * 0.75);
  const edges = lines.map((line) => line.right).sort((a, b) => a - b);
  const columnRight = edges[Math.floor(edges.length * 0.8)] ?? 0;
  const columnLeft = lines.reduce((edge, line) => Math.min(edge, line.x), columnRight);
  const columnWidth = columnRight - columnLeft;
  // Notes/cheat-sheet tables put short labels in a left column and wrapped content in a right
  // column: a continuation line starting there jumps far past the label edge and must stay in
  // the same paragraph instead of looking like a first-line paragraph indent.
  const contentShift = Math.max(typicalSize * 4, columnWidth * 0.12);
  const hasContentColumn = lines.filter((line) => line.x - columnLeft > contentShift).length >= 2;
  let previous: Line | undefined;
  let paragraph: Line[] = [];
  function flush() {
    if (paragraph.length) blocks.push({ type: 'p', lines: paragraph });
    paragraph = [];
  }
  for (const line of lines) {
    if (REFERENCES.test(line.text) || /^abstract$/i.test(line.text)) {
      flush();
      blocks.push({ type: 'h2', lines: [line] });
      state.references = REFERENCES.test(line.text);
      previous = undefined;
      continue;
    }
    if (previous) {
      const gap = line.y - previous.y > Math.max(typicalSize * 1.55, pitch * 1.38);
      const labelToContent = hasContentColumn &&
        previous.x - columnLeft <= typicalSize * 2 &&
        line.x - columnLeft > contentShift;
      const contentToLabel = hasContentColumn &&
        previous.x - columnLeft > contentShift &&
        line.x - columnLeft <= typicalSize * 2;
      const listItem = /^(?:\d+[.)]|[-•*])\s/.test(line.text) && line.x - columnLeft <= typicalSize * 1.5;
      const listContinuation = paragraph.length > 0 &&
        /^(?:\d+[.)]|[-•*])\s/.test(paragraph[0].text) &&
        !/^(?:\d+[.)]|[-•*])\s/.test(line.text) &&
        line.x - paragraph[0].x <= typicalSize * 3;
      const firstLine = !labelToContent && !listContinuation &&
        (state.references ? previous.x - line.x : line.x - previous.x) > indent;
      const endsSentence = /[.!?]["”’)]?$/.test(previous.text);
      const veryShort = previous.right - columnLeft < columnWidth * 0.53 && !/[-\u00ad‐,:;]$/.test(previous.text);
      const shortEnd = (endsSentence || veryShort) && /^[A-Z“(]/.test(line.text) &&
        columnRight - previous.right > Math.max(typicalSize * 2.1, columnWidth * 0.15);
      if (gap || firstLine || contentToLabel || listItem ||
        (state.references ? /^\[\d+\]/.test(line.text) : shortEnd)) flush();
    }
    paragraph.push(line);
    previous = line;
  }
  flush();
  return blocks;
}

function separateAnnotations(lines: Line[], bodySize: number, height: number) {
  const removed = new Set<number>();
  const annotations: DraftBlock[] = [];
  for (const [index, caption] of lines.entries()) {
    if (!FIGURE.test(caption.text)) continue;
    let first = index;
    while (first > 0) {
      const line = lines[first - 1];
      if (caption.y - line.y > height * 0.19 || prose(line) || REFERENCES.test(line.text)) break;
      first--;
    }
    // Suppress short labels only when they cluster directly above a caption.
    if (index - first >= 2 && lines.slice(first, index).some((line) => line.size < bodySize * 0.88)) {
      for (let i = first; i < index; i++) removed.add(i);
    }
    let end = index + 1;
    while (end < lines.length) {
      const next = lines[end];
      if (next.y - lines[end - 1].y > caption.size * 1.52 ||
        Math.abs(next.size - caption.size) > caption.size * 0.09 ||
        Math.abs(next.x - caption.x) > caption.size * 1.2 || FIGURE.test(next.text)) break;
      end++;
    }
    for (let i = index; i < end; i++) removed.add(i);
    annotations.push({ type: 'p', lines: lines.slice(index, end) });
  }
  let footnotes = lines.length;
  while (footnotes > 0) {
    const line = lines[footnotes - 1];
    if (line.y < height * 0.84 || line.size > bodySize * 0.82) break;
    footnotes--;
  }
  if (lines.slice(footnotes).some((line) => /^(?:\d{1,2}\s|[†‡*])|https?:\/\//.test(line.text))) {
    const noteLines = lines.slice(footnotes).filter((_, i) => !removed.has(footnotes + i));
    if (noteLines.length) annotations.push({ type: 'p', lines: noteLines });
    for (let i = footnotes; i < lines.length; i++) removed.add(i);
  }
  return { body: lines.filter((_, i) => !removed.has(i)), annotations };
}

function bandBlocks(columns: Line[][], state: { references: boolean }, height: number, bodySize: number): DraftBlock[] {
  const parts = columns.map((lines) => separateAnnotations(lines, bodySize, height));
  const flows = parts.map(({ body }) => paragraphs(body, state));
  if (flows.length === 2) {
    const lastLeft = flows[0].at(-1);
    const firstRight = flows[1][0];
    const leftEnd = lastLeft?.lines.at(-1);
    const rightEnd = parts[1].body.at(-1);
    if (lastLeft?.type === 'p' && firstRight?.type === 'p' && leftEnd && rightEnd &&
      leftEnd.y >= rightEnd.y - height * 0.075 && !/[.!?:;]["”’)]?$/.test(leftEnd.text) &&
      /^[a-z]/.test(firstRight.lines[0].text)) {
      lastLeft.lines.push(...firstRight.lines);
      flows[1].shift();
    }
  }
  const body = flows.flat();
  for (const annotation of parts.flatMap((part) => part.annotations).sort((a, b) => a.lines[0].y - b.lines[0].y)) {
    const next = body.findIndex((block) => block.lines[0].y >= annotation.lines[0].y);
    body.splice(next < 0 ? body.length : next, 0, annotation);
  }
  return body;
}

function brokenWord(previous: string, next: string) {
  const prefix = previous.match(/([A-Za-z]+(?:-[A-Za-z]+)*)[-\u00ad‐]$/)?.[1];
  const suffix = next.match(/^([a-z]+(?:-[a-z]+)*)/)?.[1];
  if (!prefix || !suffix) return undefined;
  return { joined: (prefix + suffix).toLowerCase(), hyphenated: (prefix + '-' + suffix).toLowerCase() };
}

async function renderBlocks(drafts: DraftBlock[], isWord: IsWord): Promise<Block[]> {
  const known = new Map<string, Promise<boolean>>();
  function check(word: string): Promise<boolean> {
    const cached = known.get(word);
    if (cached) return cached;
    const pending = Promise.resolve(isWord(word));
    known.set(word, pending);
    return pending;
  }
  return Promise.all(drafts.map(async ({ type, lines }) => {
    const joins = await Promise.all(lines.slice(1).map(async (line, i) => {
      const pair = brokenWord(lines[i].text, line.text);
      if (!pair) return 'space';
      return await check(pair.joined) && !await check(pair.hyphenated) ? 'remove' : 'keep';
    }));
    let text = lines[0].text;
    for (const [index, join] of joins.entries()) {
      if (join === 'remove') text = text.slice(0, -1);
      if (join === 'space') text += ' ';
      if (join === 'keep' && text.endsWith('\u00ad')) text = text.slice(0, -1) + '-';
      text += lines[index + 1].text;
    }
    return { type, text: text.replace(/\u00ad/g, '') };
  }));
}

/** Reconstruct plain-text blocks from pdf.js coordinates. */
export async function reconstructPdf(
  pages: readonly PdfTextPage[], isWord: IsWord = () => false
): Promise<{ blocks: Block[]; title?: string }> {
  const rowsByPage = pages.map(buildRows);
  const runs = new Map<string, number>();
  rowsByPage.forEach((rows, index) => {
    const keys = new Set(rows.map((row) => marginKey(row, pages[index].height)));
    for (const key of keys) if (key) runs.set(key, (runs.get(key) ?? 0) + 1);
  });
  const drafts: DraftBlock[] = [];
  let title: string | undefined;
  const state = { references: false };
  for (const [index, page] of pages.entries()) {
    let rows = rowsByPage[index].filter((row) => {
      const key = marginKey(row, page.height);
      return key !== 'page-number' && (!key || (runs.get(key) ?? 0) < 2);
    });
    const bodySize = median(rows.map((row) => row.size), 10);
    if (index === 0) {
      const selected = new Set(titleRows(rows, page.height, page.width, bodySize));
      if (selected.size) {
        title = [...selected].map((row) => joinParts(row.parts, row.y).text).join(' ');
        rows = rows.filter((row) => !selected.has(row));
      }
    }
    for (const band of orderBands(rows, page.width, bodySize, index === 0)) {
      drafts.push(...bandBlocks(band, state, page.height, bodySize));
    }
  }
  return { blocks: await renderBlocks(drafts, isWord), title };
}
