/** Pure line-based diff for consecutive outline revisions. No HTML, no dependency. */

export type DiffRowType = 'same' | 'added' | 'removed';

export interface DiffRow {
  type: DiffRowType;
  text: string;
  /** 1-based line number in the left (older) or right (newer) document when applicable. */
  leftNo?: number;
  rightNo?: number;
}

export interface OutlineDiffResult {
  rows: DiffRow[];
  added: number;
  removed: number;
  unchanged: number;
}

function splitLines(markdown: string): string[] {
  return markdown.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
}

/** Longest common subsequence diff over lines; deterministic and small for learning outlines. */
export function diffOutlineLines(beforeMarkdown: string, afterMarkdown: string): OutlineDiffResult {
  const a = splitLines(beforeMarkdown ?? '');
  const b = splitLines(afterMarkdown ?? '');
  const n = a.length;
  const m = b.length;
  const table: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ type: 'same', text: a[i], leftNo: i + 1, rightNo: j + 1 });
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      rows.push({ type: 'removed', text: a[i], leftNo: i + 1 });
      i++;
    } else {
      rows.push({ type: 'added', text: b[j], rightNo: j + 1 });
      j++;
    }
  }
  while (i < n) {
    rows.push({ type: 'removed', text: a[i], leftNo: i + 1 });
    i++;
  }
  while (j < m) {
    rows.push({ type: 'added', text: b[j], rightNo: j + 1 });
    j++;
  }
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  for (const row of rows) {
    if (row.type === 'added') added++;
    else if (row.type === 'removed') removed++;
    else unchanged++;
  }
  return { rows, added, removed, unchanged };
}

/** Keeps a few unchanged context lines around each change, collapsing long untouched stretches. */
export function diffWithContext(result: OutlineDiffResult, context = 2): Array<DiffRow | { type: 'gap'; text: string }> {
  const keep = new Set<number>();
  result.rows.forEach((row, idx) => {
    if (row.type === 'same') return;
    for (let k = Math.max(0, idx - context); k <= Math.min(result.rows.length - 1, idx + context); k++) keep.add(k);
  });
  const out: Array<DiffRow | { type: 'gap'; text: string }> = [];
  let skipped = 0;
  result.rows.forEach((row, idx) => {
    if (keep.has(idx)) {
      if (skipped > 0) {
        out.push({ type: 'gap', text: `… 省略 ${skipped} 行未改动内容 …` });
        skipped = 0;
      }
      out.push(row);
    } else {
      skipped++;
    }
  });
  if (skipped > 0) out.push({ type: 'gap', text: `… 省略 ${skipped} 行未改动内容 …` });
  return out;
}
