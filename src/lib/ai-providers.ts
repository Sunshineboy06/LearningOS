import { gatewayProviders, isProviderUsable } from './gateway';
import { db } from './db';
import { providersChanged } from './events';
import { betaDefaultDeepSeekKey, isBetaBuild } from './beta-env';
import type {
  AiBudgetConfig,
  AiBudgetUsage,
  AiFeatureKind,
  AiProviderConfig,
  AiSettings,
  AiUsageLog
} from './types';

export const LEGACY_AI_STORAGE_KEY = 'lo.ai';
const PROVIDERS_STORAGE_KEY = 'lo.ai.providers';
const BUDGET_STORAGE_KEY = 'lo.ai.budget';
const LEGACY_PROVIDER_ID = 'default';
const BETA_DEFAULT_PROVIDER_ID = 'beta-deepseek-default';
const BETA_DEFAULT_SEEDED_KEY = 'lo.betaDefaultProvider';

export const onProvidersChanged = providersChanged.subscribe;

export interface SaveAiProviderInput {
  id?: string;
  label?: string;
  baseUrl: string;
  apiKey?: string;
  model: string;
  models?: string[];
  enabled?: boolean;
  isDefault?: boolean;
  inputPricePerMillion?: number;
  outputPricePerMillion?: number;
  preferredFor?: AiFeatureKind[];
}

export type AiBudgetPatch = Partial<AiBudgetConfig> & {
  /** Shorthand alias for monthlyTokenLimit. */
  tokenLimit?: number | null;
};

export interface MonthlyAiUsage extends AiBudgetUsage {
  monthKey: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  calls: number;
  successCalls: number;
  failedCalls: number;
  estimatedCostUsd: number;
  warning: boolean;
  blocked: boolean;
}

export interface RecordAiUsageInput {
  id?: string;
  providerId?: string;
  providerLabel?: string;
  model: string;
  feature?: AiFeatureKind;
  spaceId?: string;
  articleId?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
  latencyMs?: number;
  success: boolean;
  errorCode?: string;
  createdAt?: number;
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage may be unavailable in restricted contexts.
  }
}

function inferProviderLabel(baseUrl: string, model: string): string {
  const lower = baseUrl.toLowerCase();
  if (lower.includes('deepseek')) return 'DeepSeek';
  if (lower.includes('openai.com')) return 'OpenAI';
  if (lower.includes('intern-ai.org.cn')) return '书生·端砚';
  if (lower.includes('anthropic')) return 'Anthropic';
  if (lower.includes('dashscope')) return '通义千问';
  if (lower.includes('moonshot')) return 'Moonshot';
  if (lower.includes('bigmodel')) return '智谱 AI';
  try {
    const host = new URL(baseUrl).hostname;
    if (host) return host;
  } catch {
    // Fall back to model name.
  }
  return model.trim() || '自定义 AI 服务';
}

function readLegacySettingsRaw(): AiSettings | null {
  const raw = readStorage(LEGACY_AI_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AiSettings> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.baseUrl !== 'string' || typeof parsed.apiKey !== 'string' || typeof parsed.model !== 'string') {
      return null;
    }
    return { baseUrl: parsed.baseUrl, apiKey: parsed.apiKey, model: parsed.model };
  } catch {
    return null;
  }
}

function writeLegacySettingsRaw(settings: AiSettings | null): void {
  if (settings) writeStorage(LEGACY_AI_STORAGE_KEY, JSON.stringify(settings));
  else writeStorage(LEGACY_AI_STORAGE_KEY, null);
}

function sanitizeProvider(raw: unknown): AiProviderConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Partial<AiProviderConfig>;
  if (typeof item.id !== 'string' || !item.id.trim()) return null;
  if (typeof item.baseUrl !== 'string' || typeof item.model !== 'string') return null;
  const now = Date.now();
  const baseUrl = item.baseUrl.trim();
  const model = item.model.trim();
  const apiKey = typeof item.apiKey === 'string' ? item.apiKey : '';
  const label = typeof item.label === 'string' && item.label.trim()
    ? item.label.trim()
    : inferProviderLabel(baseUrl, model);
  const models = Array.isArray(item.models)
    ? item.models.filter((m): m is string => typeof m === 'string' && Boolean(m.trim())).map((m) => m.trim())
    : undefined;
  const preferredFor = Array.isArray(item.preferredFor)
    ? item.preferredFor.filter((f): f is AiFeatureKind => typeof f === 'string')
    : undefined;

  return {
    id: item.id.trim(),
    label,
    baseUrl,
    apiKey,
    model,
    ...(models && models.length > 0 ? { models } : {}),
    enabled: item.enabled !== false,
    isDefault: Boolean(item.isDefault),
    ...(typeof item.inputPricePerMillion === 'number' && Number.isFinite(item.inputPricePerMillion) && item.inputPricePerMillion >= 0
      ? { inputPricePerMillion: item.inputPricePerMillion }
      : {}),
    ...(typeof item.outputPricePerMillion === 'number' && Number.isFinite(item.outputPricePerMillion) && item.outputPricePerMillion >= 0
      ? { outputPricePerMillion: item.outputPricePerMillion }
      : {}),
    ...(preferredFor && preferredFor.length > 0 ? { preferredFor } : {}),
    createdAt: typeof item.createdAt === 'number' && Number.isFinite(item.createdAt) ? item.createdAt : now,
    updatedAt: typeof item.updatedAt === 'number' && Number.isFinite(item.updatedAt) ? item.updatedAt : now
  };
}

function readStoredProviders(): AiProviderConfig[] | null {
  const raw = readStorage(PROVIDERS_STORAGE_KEY);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const list: AiProviderConfig[] = [];
    for (const item of parsed) {
      const clean = sanitizeProvider(item);
      if (!clean || seen.has(clean.id)) continue;
      seen.add(clean.id);
      list.push(clean);
    }
    return list;
  } catch {
    return [];
  }
}

function sortProviders(list: AiProviderConfig[]): AiProviderConfig[] {
  return [...list].sort((a, b) => {
    if (Boolean(a.isDefault) !== Boolean(b.isDefault)) return a.isDefault ? -1 : 1;
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    return a.createdAt - b.createdAt;
  });
}

function pickActiveDefault(list: AiProviderConfig[]): AiProviderConfig | null {
  return (
    list.find((p) => p.isDefault && isProviderUsable(p)) ??
    list.find(p => isProviderUsable(p)) ??
    list.find((p) => p.isDefault && p.enabled) ??
    list.find((p) => p.enabled) ??
    null
  );
}

function syncLegacyFromProviders(list: AiProviderConfig[]): void {
  const active = pickActiveDefault(list);
  if (active) {
    writeLegacySettingsRaw({
      baseUrl: active.baseUrl,
      apiKey: active.apiKey,
      model: active.model
    });
  } else {
    writeLegacySettingsRaw(null);
  }
}

function writeStoredProviders(list: AiProviderConfig[], syncLegacy = true): void {
  const sorted = sortProviders(list);
  writeStorage(PROVIDERS_STORAGE_KEY, JSON.stringify(sorted));
  if (syncLegacy) syncLegacyFromProviders(sorted);
}

export function providerToAiSettings(provider: AiProviderConfig): AiSettings {
  return {
    ...(provider.gateway ? { gateway: provider.gateway } : {}),
    baseUrl: provider.baseUrl,
    apiKey: provider.apiKey,
    model: provider.model
  };
}

export function listAiProviders(): AiProviderConfig[] {
  return [...gatewayProviders(), ...manualProviders()];
}

function manualProviders(): AiProviderConfig[] {
  const stored = readStoredProviders();
  if (stored !== null) return sortProviders(stored);

  const legacy = readLegacySettingsRaw();
  if (!legacy) return [];
  const now = Date.now();
  return [
    {
      id: LEGACY_PROVIDER_ID,
      label: inferProviderLabel(legacy.baseUrl, legacy.model),
      baseUrl: legacy.baseUrl,
      apiKey: legacy.apiKey,
      model: legacy.model,
      enabled: true,
      isDefault: true,
      createdAt: now,
      updatedAt: now
    }
  ];
}

export function saveAiProvider(input: SaveAiProviderInput): AiProviderConfig {
  const current = manualProviders();
  const now = Date.now();
  const id = input.id?.trim() || crypto.randomUUID();
  const existingIndex = current.findIndex((p) => p.id === id);
  const existing = existingIndex >= 0 ? current[existingIndex] : undefined;

  const baseUrl = input.baseUrl.trim();
  const model = input.model.trim();
  const apiKey = input.apiKey !== undefined ? input.apiKey : (existing?.apiKey ?? '');
  const label = input.label?.trim() || existing?.label || inferProviderLabel(baseUrl, model);
  const enabled = input.enabled ?? existing?.enabled ?? true;
  const shouldBeDefault =
    input.isDefault === true ||
    (existing?.isDefault && input.isDefault !== false) ||
    current.length === 0 ||
    !current.some((p) => p.isDefault);

  const next: AiProviderConfig = {
    id,
    label,
    baseUrl,
    apiKey,
    model,
    ...(input.models !== undefined
      ? (input.models.length > 0 ? { models: input.models.map((m) => m.trim()).filter(Boolean) } : {})
      : (existing?.models ? { models: existing.models } : {})),
    enabled,
    isDefault: shouldBeDefault,
    ...(input.inputPricePerMillion !== undefined
      ? (Number.isFinite(input.inputPricePerMillion) && input.inputPricePerMillion >= 0
          ? { inputPricePerMillion: input.inputPricePerMillion }
          : {})
      : (existing?.inputPricePerMillion !== undefined ? { inputPricePerMillion: existing.inputPricePerMillion } : {})),
    ...(input.outputPricePerMillion !== undefined
      ? (Number.isFinite(input.outputPricePerMillion) && input.outputPricePerMillion >= 0
          ? { outputPricePerMillion: input.outputPricePerMillion }
          : {})
      : (existing?.outputPricePerMillion !== undefined ? { outputPricePerMillion: existing.outputPricePerMillion } : {})),
    ...(input.preferredFor !== undefined
      ? (input.preferredFor.length > 0 ? { preferredFor: [...input.preferredFor] } : {})
      : (existing?.preferredFor ? { preferredFor: existing.preferredFor } : {})),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };

  const updated = existingIndex >= 0
    ? current.map((p, idx) => (idx === existingIndex ? next : p))
    : [...current, next];

  if (next.isDefault) {
    for (const p of updated) {
      if (p.id !== next.id) p.isDefault = false;
    }
  }

  writeStoredProviders(updated, true);
  providersChanged.emit();
  return next;
}

export function deleteAiProvider(id: string): boolean {
  const current = manualProviders();
  const target = current.find((p) => p.id === id);
  if (!target) return false;

  const remaining = current.filter((p) => p.id !== id);
  if (target.isDefault && remaining.length > 0) {
    const replacement = remaining.find((p) => p.enabled) ?? remaining[0];
    replacement.isDefault = true;
    replacement.updatedAt = Date.now();
  }

  writeStoredProviders(remaining, true);
  providersChanged.emit();
  return true;
}

export function setDefaultAiProvider(id: string): AiProviderConfig | null {
  const current = manualProviders();
  const target = current.find((p) => p.id === id);
  if (!target) return null;

  const now = Date.now();
  const updated = current.map((p) => ({
    ...p,
    isDefault: p.id === id,
    enabled: p.id === id ? true : p.enabled,
    updatedAt: p.id === id ? now : p.updatedAt
  }));

  writeStoredProviders(updated, true);
  providersChanged.emit();
  return updated.find((p) => p.id === id) ?? null;
}

export function resolveAiProvider(preferredId?: string, feature?: AiFeatureKind): AiProviderConfig | null {
  const providers = listAiProviders();
  const usable = isProviderUsable;

  if (preferredId) {
    const matched = providers.find((p) => p.id === preferredId);
    if (usable(matched)) return matched;
  }

  if (feature) {
    const preferred = providers.filter((p) => usable(p) && p.preferredFor?.includes(feature));
    if (preferred.length > 0) {
      return preferred.find((p) => p.isDefault) ?? preferred[0];
    }
  }

  const gateway = providers.find(p => p.gateway && usable(p));
  if (gateway) return gateway;

  const defaultProvider = providers.find((p) => p.isDefault && usable(p));
  if (defaultProvider) return defaultProvider;

  const firstUsable = providers.find((p) => usable(p));
  if (firstUsable) return firstUsable;

  const legacy = readLegacySettingsRaw();
  if (legacy?.apiKey?.trim()) {
    const now = Date.now();
    return {
      id: LEGACY_PROVIDER_ID,
      label: inferProviderLabel(legacy.baseUrl, legacy.model),
      baseUrl: legacy.baseUrl,
      apiKey: legacy.apiKey,
      model: legacy.model,
      enabled: true,
      isDefault: true,
      createdAt: now,
      updatedAt: now
    };
  }
  return null;
}

/**
 * Beta test builds ship with a default DeepSeek provider so acceptance testing can exercise
 * AI features immediately. The key is injected only by Vite mode "beta" from a git-ignored
 * local env file; formal builds have no key and this function does nothing.
 */
export function ensureBetaDefaultProvider(): AiProviderConfig | null {
  const apiKey = betaDefaultDeepSeekKey();
  if (!isBetaBuild() || !apiKey) return null;
  try {
    if (localStorage.getItem(BETA_DEFAULT_SEEDED_KEY) === '1') return null;
    localStorage.setItem(BETA_DEFAULT_SEEDED_KEY, '1');
  } catch {
    return null;
  }
  if (manualProviders().length > 0 || readLegacySettingsRaw()?.apiKey?.trim()) return null;
  return saveAiProvider({
    id: BETA_DEFAULT_PROVIDER_ID,
    label: 'DeepSeek（Beta 默认）',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey,
    model: 'deepseek-chat',
    enabled: true,
    isDefault: true
  });
}

/** True when the user has a usable AI configuration of their own (not just the Beta default). */
export function hasUserConfiguredAi(): boolean {
  const providers = listAiProviders();
  if (providers.some((p) => p.id !== BETA_DEFAULT_PROVIDER_ID && isProviderUsable(p))) return true;
  const stored = readStoredProviders();
  return (stored === null || stored.length === 0) && Boolean(readLegacySettingsRaw()?.apiKey?.trim());
}

/**
 * Compatibility helper for legacy `getAiSettings()` in `ai.ts`.
 * Reads `lo.ai` first; falls back to the active default enabled provider when multi-providers are configured.
 */
export function resolveLegacyAiSettings(): AiSettings | null {
  const legacy = readLegacySettingsRaw();
  if (legacy) return legacy;

  const stored = readStoredProviders();
  if (!stored || stored.length === 0) return null;
  const active = pickActiveDefault(stored);
  return active ? providerToAiSettings(active) : null;
}

/**
 * Compatibility helper for legacy `setAiSettings()` in `ai.ts`.
 * Synchronizes `lo.ai` with the multi-provider list so both entry points stay consistent.
 */
export function syncFromLegacyAiSettings(settings: AiSettings | null): void {
  writeLegacySettingsRaw(settings);
  const stored = readStoredProviders();

  if (settings === null) {
    if (stored !== null) {
      const updated = stored
        .filter((p) => p.id !== LEGACY_PROVIDER_ID)
        .map((p) => (p.enabled ? { ...p, enabled: false, updatedAt: Date.now() } : p));
      if (updated.length === 0) writeStorage(PROVIDERS_STORAGE_KEY, null);
      else writeStoredProviders(updated, false);
      providersChanged.emit();
    }
    return;
  }

  const now = Date.now();
  if (stored && stored.length > 0) {
    const defaultIdx = stored.findIndex((p) => p.isDefault);
    const idx = defaultIdx >= 0 ? defaultIdx : 0;
    const target = stored[idx];
    const updated = stored.map((p, i) =>
      i === idx
        ? {
            ...p,
            baseUrl: settings.baseUrl,
            apiKey: settings.apiKey,
            model: settings.model,
            enabled: true,
            isDefault: true,
            updatedAt: now
          }
        : { ...p, isDefault: false }
    );
    if (!target.label.trim()) {
      updated[idx].label = inferProviderLabel(settings.baseUrl, settings.model);
    }
    writeStoredProviders(updated, false);
    providersChanged.emit();
  }
}

// ---------- Budget & Usage ----------

const DEFAULT_BUDGET: AiBudgetConfig = {
  enabled: false,
  dailyTokenLimit: null,
  monthlyTokenLimit: null,
  dailyCostLimitUsd: null,
  monthlyCostLimitUsd: null,
  warnThreshold: 0.8,
  hardStop: true,
  updatedAt: 0
};

function normalizeLimit(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

export function getAiBudget(): AiBudgetConfig {
  const raw = readStorage(BUDGET_STORAGE_KEY);
  if (!raw) return { ...DEFAULT_BUDGET };
  try {
    const parsed = JSON.parse(raw) as Partial<AiBudgetConfig> | null;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_BUDGET };
    const warn = typeof parsed.warnThreshold === 'number' && Number.isFinite(parsed.warnThreshold)
      ? Math.min(1, Math.max(0.1, parsed.warnThreshold))
      : DEFAULT_BUDGET.warnThreshold;
    return {
      enabled: Boolean(parsed.enabled),
      dailyTokenLimit: normalizeLimit(parsed.dailyTokenLimit),
      monthlyTokenLimit: normalizeLimit(parsed.monthlyTokenLimit),
      dailyCostLimitUsd: normalizeLimit(parsed.dailyCostLimitUsd),
      monthlyCostLimitUsd: normalizeLimit(parsed.monthlyCostLimitUsd),
      warnThreshold: warn,
      hardStop: parsed.hardStop !== false,
      updatedAt: typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : 0
    };
  } catch {
    return { ...DEFAULT_BUDGET };
  }
}

export function setAiBudget(cfg: AiBudgetPatch): AiBudgetConfig {
  const current = getAiBudget();
  const monthlyTokenInput = cfg.monthlyTokenLimit !== undefined ? cfg.monthlyTokenLimit : cfg.tokenLimit;
  const dailyTokenLimit = cfg.dailyTokenLimit !== undefined ? normalizeLimit(cfg.dailyTokenLimit) : current.dailyTokenLimit ?? null;
  const monthlyTokenLimit = monthlyTokenInput !== undefined ? normalizeLimit(monthlyTokenInput) : current.monthlyTokenLimit ?? null;
  const dailyCostLimitUsd = cfg.dailyCostLimitUsd !== undefined ? normalizeLimit(cfg.dailyCostLimitUsd) : current.dailyCostLimitUsd ?? null;
  const monthlyCostLimitUsd = cfg.monthlyCostLimitUsd !== undefined ? normalizeLimit(cfg.monthlyCostLimitUsd) : current.monthlyCostLimitUsd ?? null;
  const hasAnyLimit = Boolean(dailyTokenLimit || monthlyTokenLimit || dailyCostLimitUsd || monthlyCostLimitUsd);

  const enabled = cfg.enabled !== undefined
    ? Boolean(cfg.enabled)
    : (hasAnyLimit ? true : current.enabled);

  const warnThreshold = cfg.warnThreshold !== undefined && Number.isFinite(cfg.warnThreshold)
    ? Math.min(1, Math.max(0.1, cfg.warnThreshold))
    : current.warnThreshold;

  const next: AiBudgetConfig = {
    enabled,
    dailyTokenLimit,
    monthlyTokenLimit,
    dailyCostLimitUsd,
    monthlyCostLimitUsd,
    warnThreshold,
    hardStop: cfg.hardStop !== undefined ? Boolean(cfg.hardStop) : current.hardStop,
    updatedAt: Date.now()
  };

  writeStorage(BUDGET_STORAGE_KEY, JSON.stringify(next));
  providersChanged.emit();
  return next;
}

export function hasActiveBudgetLimits(config: AiBudgetConfig = getAiBudget()): boolean {
  if (!config.enabled) return false;
  return Boolean(
    (config.monthlyTokenLimit && config.monthlyTokenLimit > 0) ||
    (config.dailyTokenLimit && config.dailyTokenLimit > 0) ||
    (config.monthlyCostLimitUsd && config.monthlyCostLimitUsd > 0) ||
    (config.dailyCostLimitUsd && config.dailyCostLimitUsd > 0)
  );
}

export function formatMonthKey(ts = Date.now()): string {
  const d = new Date(ts);
  const y = String(d.getFullYear()).padStart(4, '0');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function monthBounds(monthKey: string): { start: number; end: number } {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0).getTime();
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 1, 0, 0, 0, 0).getTime();
    return { start, end };
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const start = new Date(year, month, 1, 0, 0, 0, 0).getTime();
  const end = new Date(year, month + 1, 1, 0, 0, 0, 0).getTime();
  return { start, end };
}

function dayBounds(ts: number): { start: number; end: number } {
  const d = new Date(ts);
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 0).getTime();
  return { start, end };
}

export function estimateCostUsd(
  promptTokens: number,
  completionTokens: number,
  provider?: Pick<AiProviderConfig, 'inputPricePerMillion' | 'outputPricePerMillion'> | null
): number {
  const inPrice = provider?.inputPricePerMillion ?? 0;
  const outPrice = provider?.outputPricePerMillion ?? 0;
  if (inPrice <= 0 && outPrice <= 0) return 0;
  const cost = (Math.max(0, promptTokens) / 1_000_000) * inPrice + (Math.max(0, completionTokens) / 1_000_000) * outPrice;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

export function estimateTokensFromText(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  let cjkChars = 0;
  let otherChars = 0;
  for (const ch of trimmed) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3000 && code <= 0x303f) || (code >= 0xff00 && code <= 0xffef)) {
      cjkChars++;
    } else {
      otherChars++;
    }
  }
  return Math.max(1, Math.ceil(cjkChars * 0.75 + otherChars / 4));
}

export async function recordAiUsage(entry: RecordAiUsageInput): Promise<AiUsageLog> {
  const providers = listAiProviders();
  const matchedProvider = entry.providerId
    ? providers.find((p) => p.id === entry.providerId)
    : providers.find((p) => p.model === entry.model && p.isDefault) ?? providers.find((p) => p.model === entry.model);

  const promptTokens = Math.max(0, Math.round(entry.promptTokens ?? 0));
  const completionTokens = Math.max(0, Math.round(entry.completionTokens ?? 0));
  const totalTokens = entry.totalTokens !== undefined
    ? Math.max(0, Math.round(entry.totalTokens))
    : promptTokens + completionTokens;
  const estimatedCostUsd = entry.estimatedCostUsd !== undefined && Number.isFinite(entry.estimatedCostUsd)
    ? Math.max(0, entry.estimatedCostUsd)
    : estimateCostUsd(promptTokens, completionTokens, matchedProvider);

  const log: AiUsageLog = {
    id: entry.id ?? crypto.randomUUID(),
    providerId: entry.providerId ?? matchedProvider?.id ?? LEGACY_PROVIDER_ID,
    ...(entry.providerLabel ?? matchedProvider?.label ? { providerLabel: entry.providerLabel ?? matchedProvider?.label } : {}),
    model: entry.model,
    feature: entry.feature ?? 'other',
    ...(entry.spaceId ? { spaceId: entry.spaceId } : {}),
    ...(entry.articleId ? { articleId: entry.articleId } : {}),
    promptTokens,
    completionTokens,
    totalTokens,
    estimatedCostUsd,
    ...(entry.latencyMs !== undefined && Number.isFinite(entry.latencyMs) ? { latencyMs: Math.max(0, Math.round(entry.latencyMs)) } : {}),
    success: Boolean(entry.success),
    ...(entry.errorCode ? { errorCode: entry.errorCode } : {}),
    createdAt: entry.createdAt ?? Date.now()
  };

  await db.aiUsageLogs.add(log);
  return log;
}

export async function getMonthlyAiUsage(monthKey?: string, now = Date.now()): Promise<MonthlyAiUsage> {
  const targetMonth = monthKey ?? formatMonthKey(now);
  const { start, end } = monthBounds(targetMonth);
  const today = dayBounds(now);
  const config = getAiBudget();
  const providersById = new Map(listAiProviders().map((p) => [p.id, p]));

  const logs = await db.aiUsageLogs
    .where('createdAt')
    .between(start, end, true, false)
    .toArray();

  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let monthlyCostUsd = 0;
  let dailyTokens = 0;
  let dailyCostUsd = 0;
  let successCalls = 0;
  let failedCalls = 0;

  for (const log of logs) {
    const pTokens = Math.max(0, log.promptTokens || 0);
    const cTokens = Math.max(0, log.completionTokens || 0);
    const tTokens = Math.max(0, log.totalTokens || (pTokens + cTokens));
    const cost = log.estimatedCostUsd > 0
      ? log.estimatedCostUsd
      : estimateCostUsd(pTokens, cTokens, providersById.get(log.providerId));

    promptTokens += pTokens;
    completionTokens += cTokens;
    totalTokens += tTokens;
    monthlyCostUsd += cost;
    if (log.success) successCalls++;
    else failedCalls++;

    if (log.createdAt >= today.start && log.createdAt < today.end) {
      dailyTokens += tTokens;
      dailyCostUsd += cost;
    }
  }

  monthlyCostUsd = Math.round(monthlyCostUsd * 1_000_000) / 1_000_000;
  dailyCostUsd = Math.round(dailyCostUsd * 1_000_000) / 1_000_000;

  const ratiosMonthly: number[] = [];
  if (config.monthlyTokenLimit && config.monthlyTokenLimit > 0) {
    ratiosMonthly.push(totalTokens / config.monthlyTokenLimit);
  }
  if (config.monthlyCostLimitUsd && config.monthlyCostLimitUsd > 0) {
    ratiosMonthly.push(monthlyCostUsd / config.monthlyCostLimitUsd);
  }

  const ratiosDaily: number[] = [];
  if (config.dailyTokenLimit && config.dailyTokenLimit > 0) {
    ratiosDaily.push(dailyTokens / config.dailyTokenLimit);
  }
  if (config.dailyCostLimitUsd && config.dailyCostLimitUsd > 0) {
    ratiosDaily.push(dailyCostUsd / config.dailyCostLimitUsd);
  }

  const monthlyRatio = ratiosMonthly.length > 0 ? Math.max(...ratiosMonthly) : 0;
  const dailyRatio = ratiosDaily.length > 0 ? Math.max(...ratiosDaily) : 0;
  const maxRatio = Math.max(monthlyRatio, dailyRatio);

  const isExceeded = config.enabled && maxRatio >= 1;
  const isWarning = config.enabled && maxRatio >= config.warnThreshold;
  const blocked = isExceeded && config.hardStop;

  return {
    monthKey: targetMonth,
    promptTokens,
    completionTokens,
    totalTokens,
    calls: logs.length,
    successCalls,
    failedCalls,
    estimatedCostUsd: monthlyCostUsd,
    dailyTokens,
    monthlyTokens: totalTokens,
    dailyCostUsd,
    monthlyCostUsd,
    dailyRatio,
    monthlyRatio,
    isWarning,
    isExceeded,
    warning: isWarning,
    blocked,
    config
  };
}
