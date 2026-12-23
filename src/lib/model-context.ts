import { createSignal } from './events';

const KEY = 'lo.modelContextWindows';
const MIN_CONTEXT_WINDOW = 1024;
const MAX_CONTEXT_WINDOW = 10_000_000;
const DEFAULT_CONTEXT_WINDOW = 128_000;
const AUTO_COMPRESS_RATIO = 0.5;

const changed = createSignal();
export const onModelContextWindowChanged = changed.subscribe;

export type ModelContextWindowOverrides = Record<string, number>;

function modelKey(model: string | undefined): string {
  return (model ?? '').trim().toLowerCase();
}

/** Built-in estimate for a model, ignoring user overrides. Unknown models use 128K. */
export function autoModelContextWindow(model: string | undefined): number {
  const m = modelKey(model);
  if (!m) return DEFAULT_CONTEXT_WINDOW;
  if (/gemini/.test(m)) return 1_048_576;
  if (/claude/.test(m)) return 200_000;
  if (/gpt-4\.1|gpt-5/.test(m)) return 1_047_576;
  if (/gpt-3\.5/.test(m)) return 16_385;
  if (/gpt-4o|gpt-4-turbo|o1|o3|o4/.test(m)) return 128_000;
  if (/qwen/.test(m)) return 131_072;
  if (/kimi|moonshot/.test(m)) return 131_072;
  if (/deepseek|glm|doubao|hunyuan/.test(m)) return 128_000;
  return DEFAULT_CONTEXT_WINDOW;
}

export function getModelContextWindowOverrides(): ModelContextWindowOverrides {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: ModelContextWindowOverrides = {};
    for (const [name, value] of Object.entries(parsed as Record<string, unknown>)) {
      const key = modelKey(name);
      if (key && Number.isSafeInteger(value) && (value as number) >= MIN_CONTEXT_WINDOW && (value as number) <= MAX_CONTEXT_WINDOW) {
        out[key] = value as number;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** Set or clear (tokens = null) a per-model context window. Returns the saved overrides. */
export function setModelContextWindowOverride(model: string, tokens: number | null): ModelContextWindowOverrides {
  const key = modelKey(model);
  const next = getModelContextWindowOverrides();
  if (!key) return next;
  if (tokens === null) {
    delete next[key];
  } else {
    const value = Math.floor(tokens);
    if (!Number.isFinite(value) || value < MIN_CONTEXT_WINDOW || value > MAX_CONTEXT_WINDOW) {
      throw new Error(`上下文窗口需要在 ${MIN_CONTEXT_WINDOW} 到 ${MAX_CONTEXT_WINDOW} tokens 之间`);
    }
    next[key] = value;
  }
  localStorage.setItem(KEY, JSON.stringify(next));
  changed.emit();
  return next;
}

/** Context window (tokens) for a model: user override first, then the built-in estimate. */
export function modelContextWindow(model: string | undefined): number {
  const override = getModelContextWindowOverrides()[modelKey(model)];
  return override ?? autoModelContextWindow(model);
}

/** Context length at which older turns are compressed: half of the model's window. */
export function contextCompressThreshold(model: string | undefined): number {
  return Math.max(1000, Math.floor(modelContextWindow(model) * AUTO_COMPRESS_RATIO));
}
