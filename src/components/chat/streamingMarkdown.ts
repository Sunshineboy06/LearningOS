export interface StreamingMarkdownSplit {
  /** Prefix ending at a blank line outside any open fence or display-math block. */
  stable: string;
  /** Still-changing suffix rendered on its own. */
  tail: string;
}

const CONTINUATION_START = /^([*+-]\s|\d+[.)]\s|>|\t| {4})/;

/**
 * Splits streamed Markdown so the already-settled prefix can stay memoized while only the tail
 * is re-parsed. Conservative: never splits an open code fence, display math block, or a line
 * that could continue a loose list / blockquote / indented block.
 */
export function splitStreamingMarkdown(source: string): StreamingMarkdownSplit {
  if (!source) return { stable: '', tail: '' };
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let inDisplayMath = false;
  let boundary = 0;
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
      boundary = end;
    }
    offset = end;
    if (nl === -1) break;
  }

  return { stable: source.slice(0, boundary), tail: source.slice(boundary) };
}