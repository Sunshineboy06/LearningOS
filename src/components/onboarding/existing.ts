// Load AI checks only for first-run detection or an explicit request to configure AI.
import { hasUserConfiguredAi, listArticles, listSpaces } from '../../lib';
import type { ExistingData } from './onboarding';

export async function existingData(): Promise<ExistingData> {
  const [spaces, articles] = await Promise.all([listSpaces(), listArticles()]);
  return {
    courses: spaces.length,
    materials: articles.filter((a) => a.kind !== 'sample' && !a.builtIn).length,
    aiReady: hasUserConfiguredAi()
  };
}

export { aiConfigured } from '../../lib';
