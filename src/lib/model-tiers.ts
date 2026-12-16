import { createSignal } from './events';
import { resolveAiProvider } from './ai-providers';
import type { AiFeatureKind, ModelTier, ModelTierConfig } from './types';

const KEY = 'lo.modelTiers';
const changed = createSignal();
export const onModelTiersChanged = changed.subscribe;

export type ModelTierPatch = Partial<Omit<ModelTierConfig, 'updatedAt'>>;

export function getModelTiers(): ModelTierConfig {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const config = JSON.parse(raw) as ModelTierConfig;
      if (config && typeof config === 'object' && Number.isFinite(config.updatedAt) &&
        [config.light, config.strong, config.lightModel, config.strongModel].every(v => v == null || typeof v === 'string')) return config;
    }
  } catch {
    // Fall through to the default.
  }
  return { light: null, strong: null, lightModel: null, strongModel: null, updatedAt: 0 };
}

export function setModelTiers(patch: ModelTierPatch): ModelTierConfig {
  const next: ModelTierConfig = { ...getModelTiers(), ...patch, updatedAt: Date.now() };
  localStorage.setItem(KEY, JSON.stringify(next));
  changed.emit();
  return next;
}

export function resolveTierProvider(tier: ModelTier, feature?: AiFeatureKind) {
  const config = getModelTiers();
  const provider = resolveAiProvider(config[tier] || undefined, config[tier] ? undefined : feature);
  const model = config[tier === 'light' ? 'lightModel' : 'strongModel']?.trim();
  return provider && model && (!config[tier] || config[tier] === provider.id)
    ? { ...provider, model } : provider;
}
