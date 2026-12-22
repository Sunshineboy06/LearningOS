// Build-time channel flags. `npm run beta:build` / `beta:dev` run Vite in mode "beta",
// which loads the git-ignored `.env.beta.local`; formal builds never define these values.
export function isBetaBuild(): boolean {
  return import.meta.env.VITE_LO_BETA === '1';
}

/**
 * Distribution artifacts (formal and Beta) must not inline a shared default model key into the
 * front-end bundle. Users configure their own provider at runtime in Settings.
 */
export function betaDefaultDeepSeekKey(): string {
  return '';
}