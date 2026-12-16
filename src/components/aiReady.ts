import { aiConfigured, listAiProviders } from '../lib';

/** True when any AI endpoint is usable (legacy single key or an enabled provider with a key). */
export function aiReady(): boolean {
  try {
    return aiConfigured() || listAiProviders().some((p) => p.enabled && p.apiKey.trim().length > 0);
  } catch {
    return false;
  }
}
