export const TOOL_PREFIX = '[[学习工具:';
export const LEGACY_SEARCH_PREFIX = '[[查资料:';
export const LEGACY_OUTLINE_PREFIX = '[[梳理考点:';

const CONTROL_PREFIXES = [TOOL_PREFIX, LEGACY_SEARCH_PREFIX, LEGACY_OUTLINE_PREFIX] as const;
const FORBIDDEN_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type ParsedControlMessage =
  | { kind: 'text' }
  | { kind: 'call'; tool: string; rawArgs: unknown; legacy?: 'search' | 'outline' }
  | { kind: 'invalid'; legacy?: 'search' | 'outline'; reason: string };

/**
 * Returns true while a streaming output still matches (or might become) a standalone
 * host control message so raw control syntax never leaks into visible Markdown deltas.
 */
export function shouldBufferControlPrefix(full: string): boolean {
  const start = full.trimStart();
  return CONTROL_PREFIXES.some((prefix) => prefix.startsWith(start) || start.startsWith(prefix));
}

function hasForbiddenObjectKeys(value: unknown, depth = 0): boolean {
  if (depth > 8 || !value || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasForbiddenObjectKeys(item, depth + 1));
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return true;
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_JSON_KEYS.has(key)) return true;
    if (hasForbiddenObjectKeys((value as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Parses a complete model response into either normal natural text or a single
 * host-controlled tool call. Embedded examples (e.g. `示例 [[查资料:测试]]`) stay plain text.
 */
export function parseControlMessage(raw: string): ParsedControlMessage {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'text' };

  if (trimmed.startsWith(LEGACY_SEARCH_PREFIX)) {
    const match = /^\[\[查资料:([^\[\]\r\n]{1,100})\]\]$/.exec(trimmed);
    const query = match?.[1]?.trim();
    if (!query) {
      return { kind: 'invalid', legacy: 'search', reason: '检索指令格式不完整或存在多余内容。' };
    }
    return { kind: 'call', tool: 'search', rawArgs: { query }, legacy: 'search' };
  }

  if (trimmed.startsWith(LEGACY_OUTLINE_PREFIX)) {
    const match = /^\[\[梳理考点:([\s\S]{1,2000})\]\]$/.exec(trimmed);
    const brief = match?.[1]?.trim();
    if (!brief || brief.includes('[[') || brief.includes(']]')) {
      return { kind: 'invalid', legacy: 'outline', reason: '未能识别考点修改要求，没有生成新版本。' };
    }
    return { kind: 'call', tool: 'outline', rawArgs: { brief }, legacy: 'outline' };
  }

  if (!trimmed.startsWith(TOOL_PREFIX)) {
    return { kind: 'text' };
  }

  if (!trimmed.endsWith(']]')) {
    return { kind: 'invalid', reason: '工具调用格式未正确闭合。' };
  }

  const inner = trimmed.slice(TOOL_PREFIX.length, -2).trim();
  if (!inner || CONTROL_PREFIXES.some((prefix) => inner.includes(prefix))) {
    return { kind: 'invalid', reason: '检测到重复或嵌套的工具指令，已拒绝执行。' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(inner, (key, value) => {
      if (FORBIDDEN_JSON_KEYS.has(key)) {
        throw new Error('forbidden key');
      }
      return value;
    });
  } catch {
    return { kind: 'invalid', reason: '工具调用参数不是合法 JSON，已拒绝执行。' };
  }

  if (!isPlainObject(parsed) || hasForbiddenObjectKeys(parsed)) {
    return { kind: 'invalid', reason: '工具调用格式无效，已拒绝执行。' };
  }

  const keys = Object.keys(parsed);
  if (keys.some((k) => k !== 'tool' && k !== 'args')) {
    return { kind: 'invalid', reason: '工具调用包含未允许的顶层字段，已拒绝执行。' };
  }

  if (typeof parsed.tool !== 'string' || !parsed.tool.trim()) {
    return { kind: 'invalid', reason: '缺少有效的工具名称。' };
  }

  const rawArgs = parsed.args === undefined ? {} : parsed.args;
  if (!isPlainObject(rawArgs)) {
    return { kind: 'invalid', reason: '工具参数必须是对象。' };
  }

  return {
    kind: 'call',
    tool: parsed.tool.trim(),
    rawArgs
  };
}
