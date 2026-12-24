/** Shared tolerant input helpers for 2D diagrams and 3D scenes. No evaluation happens here. */

export const DANGEROUS_KEY_RE = /^(?:href|src|srcdoc|xlink(?::href)?|on[a-z]+|script|style|html|innerHTML|outerHTML|dangerouslySetInnerHTML|formaction|action|eval|import|require|fetch|XMLHttpRequest)$/i;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function pick(obj: Record<string, unknown> | undefined, keys: readonly string[]): unknown {
  if (!obj) return undefined;
  for (const key of keys) {
    const value = obj[key];
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

export function asPoint(value: unknown): unknown {
  if (isRecord(value) && value.x === undefined && value.y === undefined) {
    const nested = pick(value, ['at', 'pos', 'position', 'center', 'location', 'point']);
    if (nested !== undefined && nested !== value) return asPoint(nested);
  }
  return value;
}

export function asVec(value: unknown): unknown {
  if (isRecord(value) && value.x === undefined && value.y === undefined) {
    const nested = pick(value, ['at', 'pos', 'position', 'location', 'point', 'coords']);
    if (nested !== undefined && nested !== value) return asVec(nested);
  }
  return value;
}

export function rangePair(value: unknown): [unknown, unknown] | undefined {
  if (Array.isArray(value) && value.length >= 2) return [value[0], value[1]];
  if (isRecord(value)) {
    const from = pick(value, ['from', 'min', 'start', 'xFrom', 'xMin', 'yFrom', 'yMin']);
    const to = pick(value, ['to', 'max', 'end', 'xTo', 'xMax', 'yTo', 'yMax']);
    if (from !== undefined && to !== undefined) return [from, to];
  }
  if (typeof value === 'string') {
    const trimmed = value.trim().replace(/^[\[(]\s*|\s*[\])]$/g, '');
    const parts = splitTopLevel(trimmed);
    if (parts.length === 2) return [parts[0], parts[1]];
  }
  return undefined;
}

export function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (depth > 0) depth--;
    } else if ((ch === ',' || ch === ';') && depth === 0) {
      parts.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts;
}

/** Accepts common field notations like "(-y, x)", "F(x,y)=(-y,x)" or "[x, y]". */
export function fieldPair(text: string): [string, string] | undefined {
  let value = text.trim();
  value = value.replace(/^(?:\\vec\s*\{?[A-Za-z]\}?|[A-Za-z]\s*\([^)]*\)|[A-Za-z])\s*=\s*/i, '');
  while (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '(' && last === ')') || (first === '[' && last === ']') || (first === '{' && last === '}')) {
      value = value.slice(1, -1).trim();
    } else break;
  }
  const parts = splitTopLevel(value);
  if (parts.length !== 2 || !parts[0] || !parts[1]) return undefined;
  return [parts[0], parts[1]];
}

export function toStringList(value: unknown): unknown {
  if (typeof value === 'string') return [value];
  return value;
}
