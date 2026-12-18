// Loaded lazily by App: `hasUserConfiguredAi` pulls in the AI modules, which must stay out of the
// first-load bundle. Only a user with no `lo.onboarding` record ever loads this.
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
