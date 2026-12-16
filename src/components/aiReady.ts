import { aiConfigured, listAiProviders, isProviderUsable } from '../lib';

/** True when any AI endpoint is usable (legacy single key or an enabled provider with a key). */
export function aiReady(): boolean {
  try {
    return aiConfigured() || listAiProviders().some(p => isProviderUsable(p));
  } catch {
    return false;
  }
}
