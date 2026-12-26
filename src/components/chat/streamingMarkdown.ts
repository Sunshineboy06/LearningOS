export interface StreamingMarkdownSplit {
  /** Prefix ending at a blank line outside any open fence or display-math block. */
  stable: string;
  /** Still-changing suffix rendered on its own. */
  tail: string;
  /** Settled chunks inside `stable` (each ends with its blank-line separator). */
  blocks: string[];
}

export interface StreamingMarkdownSplitter {
  split: (source: string) => StreamingMarkdownSplit;
}

export type StreamingPendingBlock =
  | { kind: 'code'; lang: string; code: string }
  | { kind: 'math'; raw: string; delimiter: 'dollar' | 'bracket' };

export interface StreamingTailSplit {
  /** Complete Markdown before a still-open fence / display-math block. */
  lead: string;
  /** The still-open block at the end of a streaming tail, when present. */
  pending: StreamingPendingBlock | null;
}

const CONTINUATION_START = /^([*+-]\s|\d+[.)]\s|>|\t| {4})/;
const FENCE_OPEN = /^[ ]{0,3}(`{3,}|~{3,})([^\n]*)$/;

function pushBoundary(boundaries: number[], source: string, end: number): void {
  const last = boundaries[boundaries.length - 1];
  if (last !== undefined && source.slice(last, end).trim() === '') {
    // Collapse consecutive blank lines so no whitespace-only chunk is produced.
    boundaries[boundaries.length - 1] = end;
    return;
  }
  if (last !== end) boundaries.push(end);
}

function blocksFromBoundaries(source: string, boundaries: readonly number[]): string[] {
  const blocks: string[] = [];
  let from = 0;
  for (const end of boundaries) {
    if (end > from) blocks.push(source.slice(from, end));
    from = end;
  }
  return blocks;
}

function resultFor(source: string, boundaries: readonly number[]): StreamingMarkdownSplit {
  const stableEnd = boundaries.length ? boundaries[boundaries.length - 1] : 0;
  return {
    stable: source.slice(0, stableEnd),
    tail: source.slice(stableEnd),
    blocks: blocksFromBoundaries(source, boundaries)
  };
}

/**
 * Splits streamed Markdown so the already-settled prefix can stay memoized while only the tail
 * is re-parsed. Conservative: never splits an open code fence, display math block, or a line
 * that could continue a loose list / blockquote / indented block.
 */
export function splitStreamingMarkdown(source: string): StreamingMarkdownSplit {
  if (!source) return { stable: '', tail: '', blocks: [] };
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let inDisplayMath = false;
  const boundaries: number[] = [];
  let offset = 0;

  while (offset < source.length) {
    const nl = source.indexOf('\n', offset);
    const end = nl === -1 ? source.length : nl + 1;
    const rawLine = source.slice(offset, end).replace(/\r?\n$/, '');
    const fence = rawLine.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      const marker = fence[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (
        marker[0] === fenceChar &&
        marker.length >= fenceLen &&
        rawLine.trim().slice(marker.length).trim() === ''
      ) {
        inFence = false;
      }
    }
    if (!inFence) {
      const visible = rawLine.replace(/`[^`]*`/g, '');
      const doubles = visible.match(/\$\$/g)?.length ?? 0;
      if (doubles % 2 === 1) inDisplayMath = !inDisplayMath;
    }
    if (
      !inFence &&
      !inDisplayMath &&
      rawLine.trim() === '' &&
      end < source.length &&
      !CONTINUATION_START.test(source.slice(end))
    ) {
      pushBoundary(boundaries, source, end);
    }
    offset = end;
    if (nl === -1) break;
  }

  return resultFor(source, boundaries);
}

/** Could an incomplete next line still become a list/quote/indent continuation once more text arrives? */
function mayBecomeContinuation(prefix: string): boolean {
  if (CONTINUATION_START.test(prefix)) return true;
  if (!prefix) return true;
  if (/^[ \t]+$/.test(prefix)) return true;
  if (/^[*+-]$/.test(prefix)) return true;
  if (/^\d+$/.test(prefix)) return true;
  if (/^\d+[.)]$/.test(prefix)) return true;
  return false;
}

type ScanState = {
  offset: number;
  inFence: boolean;
  fenceChar: string;
  fenceLen: number;
  inDisplayMath: boolean;
  boundaries: number[];
};

/**
 * Incremental splitter for append-only streams: only scans the newly appended complete lines,
 * keeps earlier settled chunks as the same strings, and falls back to a full scan if the source
 * is replaced. Boundaries next to a still-growing line are deferred until that line is settled
 * enough that it can no longer turn into a continuation.
 */
export function createStreamingMarkdownSplitter(): StreamingMarkdownSplitter {
  let previousSource = '';
  let previousResult: StreamingMarkdownSplit = { stable: '', tail: '', blocks: [] };
  let state: ScanState = {
    offset: 0,
    inFence: false,
    fenceChar: '',
    fenceLen: 0,
    inDisplayMath: false,
    boundaries: []
  };

  function reset(): void {
    state = { offset: 0, inFence: false, fenceChar: '', fenceLen: 0, inDisplayMath: false, boundaries: [] };
  }

  function split(source: string): StreamingMarkdownSplit {
    if (!source) {
      previousSource = '';
      reset();
      previousResult = { stable: '', tail: '', blocks: [] };
      return previousResult;
    }
    if (source === previousSource) return previousResult;
    if (previousSource && !source.startsWith(previousSource)) reset();
    previousSource = source;

    let { offset, inFence, fenceChar, fenceLen, inDisplayMath, boundaries } = state;

    while (offset < source.length) {
      const nl = source.indexOf('\n', offset);
      if (nl === -1) break; // keep the partial last line for the next update
      const end = nl + 1;
      const rawLine = source.slice(offset, end).replace(/\r?\n$/, '');

      let nextInFence = inFence;
      let nextFenceChar = fenceChar;
      let nextFenceLen = fenceLen;
      let nextInDisplayMath = inDisplayMath;

      const fence = rawLine.match(/^[ ]{0,3}(`{3,}|~{3,})/);
      if (fence) {
        const marker = fence[1];
        if (!nextInFence) {
          nextInFence = true;
          nextFenceChar = marker[0];
          nextFenceLen = marker.length;
        } else if (
          marker[0] === nextFenceChar &&
          marker.length >= nextFenceLen &&
          rawLine.trim().slice(marker.length).trim() === ''
        ) {
          nextInFence = false;
        }
      }
      if (!nextInFence) {
        const visible = rawLine.replace(/`[^`]*`/g, '');
        const doubles = visible.match(/\$\$/g)?.length ?? 0;
        if (doubles % 2 === 1) nextInDisplayMath = !nextInDisplayMath;
      }

      const isSafeBlank = !nextInFence && !nextInDisplayMath && rawLine.trim() === '';
      if (isSafeBlank) {
        if (end >= source.length) break; // trailing blank line: wait for actual content
        const nextNl = source.indexOf('\n', end);
        if (nextNl === -1) {
          // The next line is still streaming; only settle when it can no longer become a
          // continuation (lists / blockquotes can otherwise retroactively claim the paragraph).
          if (mayBecomeContinuation(source.slice(end))) break;
          pushBoundary(boundaries, source, end);
        } else {
          const nextLine = source.slice(end, nextNl + 1).replace(/\r?\n$/, '');
          if (!CONTINUATION_START.test(nextLine)) pushBoundary(boundaries, source, end);
        }
        inFence = nextInFence;
        fenceChar = nextFenceChar;
        fenceLen = nextFenceLen;
        inDisplayMath = nextInDisplayMath;
        offset = end;
        continue;
      }

      inFence = nextInFence;
      fenceChar = nextFenceChar;
      fenceLen = nextFenceLen;
      inDisplayMath = nextInDisplayMath;
      offset = end;
    }

    state = { offset, inFence, fenceChar, fenceLen, inDisplayMath, boundaries };
    previousResult = resultFor(source, boundaries);
    return previousResult;
  }

  return { split };
}

/**
 * Finds a still-open fenced code block or display-math block at the end of a streaming tail.
 * Complete blocks before it are returned as `lead`, so only the open block needs lightweight
 * rendering instead of re-parsing the whole tail on every token.
 */
export function splitStreamingTail(tail: string): StreamingTailSplit {
  if (!tail) return { lead: '', pending: null };
  const lines = tail.split('\n');
  const lineStarts: number[] = [];
  let position = 0;
  for (const line of lines) {
    lineStarts.push(position);
    position += line.length + 1;
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(FENCE_OPEN);
    if (fence) {
      const marker = fence[1];
      const fenceChar = marker[0];
      const fenceLen = marker.length;
      let closedAt = -1;
      for (let j = i + 1; j < lines.length; j++) {
        const candidate = lines[j].replace(/^[ ]{0,3}/, '');
        let run = 0;
        while (run < candidate.length && candidate[run] === fenceChar) run++;
        if (run >= fenceLen && candidate.slice(run).trim() === '') {
          closedAt = j;
          break;
        }
      }
      if (closedAt === -1) {
        const lead = i === 0 ? '' : tail.slice(0, lineStarts[i]);
        const lang = (fence[2] ?? '').trim().split(/\s+/)[0] ?? '';
        return {
          lead,
          pending: { kind: 'code', lang, code: lines.slice(i + 1).join('\n') }
        };
      }
      i = closedAt;
      continue;
    }

    const trimmed = line.trim();
    const mathKind = trimmed.startsWith('$$') ? 'dollar' : trimmed.startsWith('\\[') ? 'bracket' : null;
    if (mathKind) {
      const openDelim = mathKind === 'dollar' ? '$$' : '\\[';
      const closeDelim = mathKind === 'dollar' ? '$$' : '\\]';
      const afterOpen = trimmed.slice(openDelim.length);
      if (afterOpen.includes(closeDelim)) continue; // complete single-line formula
      let closedAt = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].includes(closeDelim)) {
          closedAt = j;
          break;
        }
      }
      if (closedAt === -1) {
        const lead = i === 0 ? '' : tail.slice(0, lineStarts[i]);
        const mathLines: string[] = [];
        if (afterOpen.trim()) mathLines.push(afterOpen.trim());
        for (let j = i + 1; j < lines.length; j++) mathLines.push(lines[j]);
        return {
          lead,
          pending: { kind: 'math', raw: mathLines.join('\n').trim(), delimiter: mathKind }
        };
      }
      i = closedAt;
    }
  }

  return { lead: tail, pending: null };
}
