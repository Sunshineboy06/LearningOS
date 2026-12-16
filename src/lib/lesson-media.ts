import type { LowConfidenceSpan } from './types';

export function captureDate(bytes: ArrayBuffer) {
  const v = new DataView(bytes);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return;
  for (let i = 2; i + 4 <= v.byteLength && v.getUint8(i) === 255;) {
    const tag = v.getUint8(i + 1);
    const end = i + 2 + v.getUint16(i + 2);
    if (tag === 218 || end > v.byteLength || end < i + 4) return;
    if (tag === 225 && end >= i + 18 && v.getUint32(i + 4) === 0x45786966) {
      const base = i + 10;
      const le = v.getUint16(base) === 0x4949;
      const u16 = (n: number) => v.getUint16(n, le);
      const u32 = (n: number) => v.getUint32(n, le);
      if (u16(base + 2) !== 42) return;
      function find(offset: number, key: number) {
        const dir = base + offset;
        if (dir + 2 > end) return;
        const count = u16(dir);
        for (let j = 0; j < count; j++) {
          const entry = dir + 2 + j * 12;
          if (entry + 12 > end) return;
          if (u16(entry) === key) return u32(entry + 8);
        }
      }
      const root = u32(base + 4);
      const date = find(find(root, 0x8769) ?? root, 0x9003);
      if (date === undefined || base + date + 19 > end) return;
      const raw = new TextDecoder().decode(new Uint8Array(bytes, base + date, 19));
      const value = Date.parse(raw.replace(/^(\d{4}):(\d\d):(\d\d) /, '$1-$2-$3T'));
      return Number.isFinite(value) ? value : undefined;
    }
    i = end;
  }
}

export function subtitles(raw: string) {
  const cues = [];
  for (const block of raw.replace(/\r/g, '').split(/\n[ \t]*\n/)) {
    const match = block.match(/^(?:(\d+):)?(\d{2}):(\d{2})[.,](\d+)\s+-->.*\n([\s\S]*)/m);
    if (!match) continue;
    const min = Number(match[1] ?? 0) * 60 + Number(match[2]);
    const text = match[5].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    if (text) cues.push({ time: min * 60 + Number(match[3]) + Number('0.' + match[4]),
      text: `[${String(min).padStart(2, '0')}:${match[3]}] ${text}` });
  }
  return cues.sort((a, b) => a.time - b.time).map(c => c.text).join('\n');
}

export function recognition(raw: string) {
  const lowConfidence: LowConfidenceSpan[] = [];
  let recognizedMarkdown = '', start = 0;
  for (const match of raw.matchAll(/⟦\?([^⟧]*)⟧/g)) {
    recognizedMarkdown += raw.slice(start, match.index);
    const offset = recognizedMarkdown.length;
    // The final pipe separates the note. Earlier pipes belong to the formula.
    const split = match[1].lastIndexOf('|');
    const guess = split < 0 ? match[1] : match[1].slice(0, split);
    const note = split < 0 ? undefined : match[1].slice(split + 1);
    recognizedMarkdown += guess || '?';
    lowConfidence.push({ start: offset, end: recognizedMarkdown.length, confidence: 0.3, note });
    start = match.index + match[0].length;
  }
  return { recognizedMarkdown: recognizedMarkdown + raw.slice(start), lowConfidence };
}

/** Preserve exact offsets outside an edit and flag the changed area for manual review. */
export function rebaseSpans(before: string, after: string, spans: LowConfidenceSpan[]) {
  let left = 0;
  while (left < before.length && before[left] === after[left]) left++;
  let oldEnd = before.length, newEnd = after.length;
  while (oldEnd > left && newEnd > left && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--; newEnd--;
  }
  const delta = after.length - before.length;
  const mapped = spans.map(span => {
    if (span.end <= left) return span;
    if (span.start >= oldEnd) return { ...span, start: span.start + delta, end: span.end + delta };
    // Multiple disjoint edits can leave an exact, unique formula between them.
    const original = before.slice(span.start, span.end);
    const start = after.indexOf(original, left);
    if (original && start >= left && start + original.length <= newEnd &&
        after.indexOf(original, start + 1) < 0 && before.indexOf(original) === before.lastIndexOf(original)) {
      return { ...span, start, end: start + original.length };
    }
    return { ...span, start: Math.min(left, span.start), end: Math.max(newEnd, span.end + delta) };
  });
  const result: LowConfidenceSpan[] = [];
  for (const span of mapped.sort((a,b) => a.start - b.start)) {
    const prior = result.at(-1);
    if (prior && prior.end > span.start) {
      prior.end = Math.max(prior.end, span.end);
      prior.note = [prior.note, span.note].filter(Boolean).join('、');
    } else result.push({ ...span });
  }
  return result;
}
